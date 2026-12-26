import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { sampleBots } from "../src/mainview/engine/mock-bots";
import { BOT_BACKOFF_LIMIT_MS, type BotRunnerDependencies, type SlackWaiting, freeSlots, newMatches, nextCheckDelay, startBotRunner } from "../src/mainview/store/bot-runner";
import { botOfWorktree } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import {
	BOT_COMMIT_LINE, type BotCheck, type BotEntry, type BotIssue, type BotList, type BotSettings, type BotTake, type ListedBot, botPrompt, readBotSkips, readBotWorktrees, withBotSkip,
	withBotWorktree, withoutBotSkip,
} from "../src/shared/bots";
import { parseSettings, serializeSettings } from "../src/shared/settings";
import { BOT_NOTICE_LIMIT, botNoticeId, describeBotNotice, isBotNotice, isBotNoticeId } from "../src/shared/status-notices";
import { manualClock } from "./support/clock";

/**
 * The bot runner (#375): when it checks, what it takes, and what it does with
 * a take, first with stand-in dependencies and a clock moved by hand, then
 * through the store over the mock engine: an agent started with the bot's
 * prompt, a staged worktree, a notify match, a failed take, an agent that is
 * not in Settings, and what a restart keeps.
 */

const TIMBER = "/work/timber";
const ISSUE: BotIssue = { key: "88", title: "Fix crash on resize", url: "https://github.com/example/timber/issues/88" };
const OTHER: BotIssue = { key: "89", title: "Fix the footer", url: "https://github.com/example/timber/issues/89" };
const THIRD: BotIssue = { key: "90", title: "Fix the header", url: "https://github.com/example/timber/issues/90" };

const sampleEntry = (name: string): Extract<BotEntry, { error: null }> => {
	const sample = sampleBots(TIMBER);
	return (sample.state === "listed" ? sample.bots : []).find(bot => bot.name === name) as Extract<BotEntry, { error: null }>;
};

const listedBot = (name: string, settings: Partial<BotSettings> = {}, state: Partial<ListedBot> = {}): ListedBot => {
	const entry = sampleEntry(name);
	return { ...entry, settings: { ...entry.settings, ...settings }, approval: "approved", on: true, ...state } as ListedBot;
};

const found = (bot: ListedBot, candidates: BotIssue[], change: Partial<Extract<BotCheck, { outcome: "found" | "none" }>> = {}): BotCheck => ({
	outcome: candidates.length > 0 ? "found" : "none", bot: bot.name, digest: bot.digest, workflowDigest: bot.workflowDigest,
	candidates: bot.settings!.level === "notify" ? [] : candidates, matches: bot.settings!.level === "notify" ? candidates : [],
	skipped: [], truncated: false, approval: "approved", on: true, ...change,
});

const taken = (key: string): BotTake => ({ outcome: "taken", bot: "bug-fixer", key, worktree: { path: `/work/timber-worktrees/${key}`, branch: `${key}-issue` }, setupSkipped: false, update: null });

/** Stand-in dependencies: each check and take answers as the test says, and every call is kept. */
function harness(bots: ListedBot[], options: { ready?: () => boolean; running?: () => number } = {}) {
	const clock = manualClock();
	const calls: string[] = [];
	const logs: string[] = [];
	const items: string[] = [];
	const failed: string[] = [];
	const took: string[] = [];
	let list: BotList = { state: "listed", slack: true, bots };
	let check: (name: string) => Promise<BotCheck> = async name => found(bots.find(bot => bot.name === name)!, []);
	let take: (key: string) => Promise<BotTake> = async key => taken(key);
	/** The Slack queue, as the store would keep it, and what it was told. */
	let queue: SlackWaiting[] = [];
	const told: string[] = [];
	const deps: BotRunnerDependencies = {
		schedule: clock.schedule,
		now: clock.now,
		repositories: () => [TIMBER],
		timberReady: options.ready ?? (() => true),
		async readBots(repository) {
			calls.push(`list ${repository}`);
			runner.listed(repository, list);
			return list;
		},
		checkBot: (_repository, name, skip) => {
			calls.push(`check ${name} [${skip.join(",")}]`);
			return check(name);
		},
		takeBot: (_repository, name, key, options) => {
			calls.push(`take ${name} ${key}${options?.slack === true ? ` --slack "${options.issue?.title}"` : ""}`);
			return take(key);
		},
		slackQueue: {
			waiting: async () => queue.map(issue => ({ ...issue })),
			taking: async (_repository, _bot, issue) => {
				calls.push(`taking ${issue.key}`);
				queue = queue.filter(other => other.key !== issue.key);
			},
			queued: async (_repository, _bot, issue, ahead) => {
				told.push(`queued ${issue.key} behind ${ahead}`);
				queue = queue.map(other => other.key === issue.key ? { ...other, state: "queued" } : other);
			},
			untaken: async (_repository, _bot, issue, result) => void told.push(`untaken ${issue.key} ${result.outcome}`),
		},
		skip: () => ["12"],
		running: options.running ?? (() => 0),
		log: (_repository, bot, text) => void logs.push(`${bot}: ${text}`),
		items: (_repository, added) => void items.push(...added.map(item => `${item.kind} ${item.bot} ${item.key}`)),
		taken: async (_repository, bot, result) => void took.push(`${bot.name} ${result.key}`),
		failed: (_repository, bot, issue, end) => {
			failed.push(`${bot} ${issue.key}`);
			logs.push(`${bot}: ${end.log}`);
		},
		advance: async () => {},
	};
	const runner = startBotRunner(deps);
	const settle = async () => {
		for (let round = 0; round < 10; round += 1) await Bun.sleep(0);
	};
	return {
		clock, calls, logs, items, failed, took, runner, settle, told,
		setQueue(next: SlackWaiting[]) {
			queue = next;
		},
		checks: () => calls.filter(call => call.startsWith("check")).length,
		setList(next: BotList) {
			list = next;
		},
		answerChecks(next: (name: string) => Promise<BotCheck>) {
			check = next;
		},
		answerTakes(next: (key: string) => Promise<BotTake>) {
			take = next;
		},
		async step(milliseconds = 0) {
			clock.advance(milliseconds);
			await settle();
		},
	};
}

describe("the runner's pure parts", () => {
	test("the free slots are the cap less the running worktrees, never below none", () => {
		expect(freeSlots(2, 0)).toBe(2);
		expect(freeSlots(2, 1)).toBe(1);
		expect(freeSlots(2, 3)).toBe(0);
	});

	test("a failing bot waits its interval, then twice as long each time, at most an hour", () => {
		expect(nextCheckDelay(60_000, 1)).toBe(60_000);
		expect(nextCheckDelay(60_000, 2)).toBe(120_000);
		expect(nextCheckDelay(60_000, 3)).toBe(240_000);
		expect(nextCheckDelay(60_000, 40)).toBe(BOT_BACKOFF_LIMIT_MS);
	});

	test("a match alerts once, and again only after it left the matches; a truncated check forgets none", () => {
		const first = newMatches(new Set(), { matches: [ISSUE, OTHER], truncated: false });
		expect(first.fresh.map(issue => issue.key)).toEqual(["88", "89"]);
		const again = newMatches(first.remember, { matches: [ISSUE, OTHER], truncated: false });
		expect(again.fresh).toEqual([]);
		const left = newMatches(again.remember, { matches: [OTHER], truncated: false });
		expect(left.fresh).toEqual([]);
		expect(newMatches(left.remember, { matches: [ISSUE, OTHER], truncated: false }).fresh.map(issue => issue.key)).toEqual(["88"]);
		const truncated = newMatches(first.remember, { matches: [OTHER], truncated: true });
		expect([...truncated.remember].sort()).toEqual(["88", "89"]);
	});

	test("the prompt is the instructions, the issue, and at pr the line asking for a commit", () => {
		const start = { level: "start" as const, instructions: "You fix small bugs." };
		expect(botPrompt(start, ISSUE)).toBe(`You fix small bugs.\n\n88: Fix crash on resize\n${ISSUE.url}`);
		expect(botPrompt({ ...start, level: "pr" }, ISSUE)).toBe(`You fix small bugs.\n\n88: Fix crash on resize\n${ISSUE.url}\n\n${BOT_COMMIT_LINE}`);
		expect(BOT_COMMIT_LINE).toBe("Commit your work when you are finished.");
	});

	test("bot worktrees and skip lists are kept by repository, once each, and read back from the settings file", () => {
		const link = { worktree: "/w/88", branch: "88-issue", bot: "bug-fixer", key: "88", title: "Fix", url: ISSUE.url, started: false };
		let links = withBotWorktree({}, TIMBER, link);
		links = withBotWorktree(links, TIMBER, { ...link, started: true });
		expect(links[TIMBER]).toEqual([{ ...link, started: true }]);
		let skips = withBotSkip({}, TIMBER, { bot: "bug-fixer", key: "88" });
		skips = withBotSkip(skips, TIMBER, { bot: "bug-fixer", key: "88" });
		expect(skips[TIMBER]).toEqual([{ bot: "bug-fixer", key: "88" }]);
		expect(withoutBotSkip(skips, TIMBER, { bot: "bug-fixer", key: "88" })).toEqual({});
		const text = serializeSettings({ repositories: [], botWorktrees: links, botSkips: skips });
		const read = parseSettings(text)!;
		expect(read.botWorktrees).toEqual(links);
		expect(read.botSkips).toEqual(skips);
		expect(readBotWorktrees({ [TIMBER]: [{ worktree: "/w/1" }, link] })).toEqual({ [TIMBER]: [link] });
		expect(readBotSkips({ [TIMBER]: [{ bot: "" , key: "1" }, { bot: "b", key: "2" }] })).toEqual({ [TIMBER]: [{ bot: "b", key: "2" }] });
	});

	test("a bot notice has its own id and words, and only a short one without control characters is shown", () => {
		const notice = describeBotNotice(TIMBER, { bot: "planner", key: "12", kind: "staged", detail: "Write the plan.", worktree: "/w/12", url: "" });
		expect(notice).toEqual({ repository: TIMBER, bot: "planner", key: "12", title: "planner staged #12", body: "Write the plan. Start its agent in the Bots view." });
		expect(describeBotNotice(TIMBER, { bot: "watcher", key: "ABU-7", kind: "notify", detail: "Review it", worktree: null, url: "" }).title).toBe("watcher found ABU-7");
		expect(isBotNoticeId(botNoticeId(notice))).toBe(true);
		expect(isBotNoticeId("session-1")).toBe(false);
		expect(isBotNotice(notice)).toBe(true);
		expect(isBotNotice({ ...notice, title: "a\u001bb" })).toBe(false);
		expect(isBotNotice({ ...notice, body: "x".repeat(501) })).toBe(false);
		// Words from Timber or the tracker are cleaned and cut short, so the main process never refuses the notice.
		const odd = describeBotNotice(TIMBER, { bot: "watcher", key: "9", kind: "take-failed", detail: `tab\there ${"x".repeat(900)}`, worktree: null, url: "" });
		expect(isBotNotice(odd)).toBe(true);
		expect(odd.body.length).toBeLessThanOrEqual(300);
	});
});

describe("the runner with stand-in dependencies", () => {
	test("an enabled, approved bot checks at once and then every everyMs", async () => {
		const run = harness([listedBot("bug-fixer", { everyMs: 60_000 })]);
		await run.step();
		await run.step();
		expect(run.checks()).toBe(1);
		expect(run.calls).toContain("check bug-fixer [12]");
		expect(run.logs).toContain("bug-fixer: Checking: timber __app-bot check --skip=12 -- bug-fixer");
		await run.step(59_999);
		expect(run.checks()).toBe(1);
		await run.step(1);
		expect(run.checks()).toBe(2);
		await run.step(60_000);
		expect(run.checks()).toBe(3);
		run.runner.stop();
	});

	test("a bot that is off, not approved, or invalid never checks", async () => {
		const run = harness([listedBot("bug-fixer", {}, { on: false }), listedBot("review-watcher", {}, { approval: "needs-approval" })]);
		await run.step();
		await run.step(600_000);
		expect(run.checks()).toBe(0);
	});

	test("an answer bot, on and approved, never checks: it watches no tracker", async () => {
		const run = harness([listedBot("slack-helper", {}, {}), listedBot("bug-fixer")]);
		await run.step();
		expect(run.calls.filter(call => call.startsWith("check"))).toEqual(["check bug-fixer [12]"]);
	});

	test("never two checks of one bot at once: the next waits for the one on its way", async () => {
		const run = harness([listedBot("bug-fixer", { everyMs: 60_000 })]);
		let answer: (check: BotCheck) => void = () => {};
		run.answerChecks(() => new Promise(resolve => answer = resolve));
		await run.step();
		await run.step();
		await run.step(60_000 * 3);
		expect(run.checks()).toBe(1);
		// Reading the list again meanwhile starts nothing either.
		run.runner.sync(TIMBER);
		await run.step();
		expect(run.checks()).toBe(1);
		answer(found(listedBot("bug-fixer"), []));
		await run.settle();
		await run.step(0);
		expect(run.checks()).toBe(2);
	});

	test("it takes each candidate up to the free slots: the cap less the running worktrees", async () => {
		const run = harness([listedBot("bug-fixer", { cap: 2 })], { running: () => 1 });
		run.answerChecks(async () => found(listedBot("bug-fixer"), [ISSUE, OTHER, THIRD]));
		await run.step();
		await run.step();
		expect(run.calls.filter(call => call.startsWith("take"))).toEqual(["take bug-fixer 88"]);
		expect(run.took).toEqual(["bug-fixer 88"]);
		expect(run.logs.some(line => line.startsWith("bug-fixer: Taking 88: timber __app-bot take --digest="))).toBe(true);
	});

	test("with every slot running, it takes nothing and says so", async () => {
		const run = harness([listedBot("bug-fixer", { cap: 2 })], { running: () => 2 });
		run.answerChecks(async () => found(listedBot("bug-fixer"), [ISSUE]));
		await run.step();
		await run.step();
		expect(run.calls.filter(call => call.startsWith("take"))).toEqual([]);
		expect(run.logs.at(-1)).toBe("bug-fixer: Found 1, but all 2 worktrees of the cap are running.");
	});

	test("a failed take goes to the store for the skip list and an item, and the next candidate is still taken", async () => {
		const run = harness([listedBot("bug-fixer", { cap: 2 })]);
		run.answerChecks(async () => found(listedBot("bug-fixer"), [ISSUE, OTHER]));
		run.answerTakes(async key => key === "88"
			? { outcome: "failed", reason: "failed", message: "A branch named 88-issue already exists.", worktree: null, released: true, update: null }
			: taken(key));
		await run.step();
		await run.step();
		expect(run.failed).toEqual(["bug-fixer 88"]);
		expect(run.took).toEqual(["bug-fixer 89"]);
		expect(run.logs).toContain("bug-fixer: Could not take 88: A branch named 88-issue already exists.");
	});

	test("a notify bot raises one item per match, and again only after the issue left the matches", async () => {
		const watcher = listedBot("review-watcher", { everyMs: 60_000 });
		const run = harness([watcher]);
		let matches = [ISSUE, OTHER];
		run.answerChecks(async () => found(watcher, matches));
		await run.step();
		await run.step();
		expect(run.items).toEqual(["notify review-watcher 88", "notify review-watcher 89"]);
		await run.step(60_000);
		expect(run.items).toHaveLength(2);
		matches = [OTHER];
		await run.step(60_000);
		matches = [ISSUE, OTHER];
		await run.step(60_000);
		expect(run.items).toEqual(["notify review-watcher 88", "notify review-watcher 89", "notify review-watcher 88"]);
		expect(run.calls.filter(call => call.startsWith("take"))).toEqual([]);
	});

	test("while Timber is not ready, a tick checks nothing and the log says so once", async () => {
		let ready = false;
		const run = harness([listedBot("bug-fixer", { everyMs: 60_000 })], { ready: () => ready });
		run.runner.sync(TIMBER);
		await run.step();
		await run.step(60_000 * 3);
		expect(run.checks()).toBe(0);
		expect(run.logs.filter(line => line.includes("Waiting for Timber"))).toHaveLength(1);
		ready = true;
		await run.step(60_000);
		expect(run.checks()).toBe(1);
	});

	test("turning a bot off stops its checks", async () => {
		const run = harness([listedBot("bug-fixer", { everyMs: 60_000 })]);
		await run.step();
		await run.step();
		expect(run.checks()).toBe(1);
		run.setList({ state: "listed", slack: true, bots: [listedBot("bug-fixer", { everyMs: 60_000 }, { on: false })] });
		run.runner.sync(TIMBER);
		await run.step();
		await run.step(600_000);
		expect(run.checks()).toBe(1);
	});

	test("a check that finds the bot off or changed stops it and reads the list again", async () => {
		const bot = listedBot("bug-fixer", { everyMs: 60_000 });
		const run = harness([bot]);
		run.answerChecks(async () => {
			run.setList({ state: "listed", slack: true, bots: [{ ...bot, approval: "needs-approval" }] });
			return found(bot, [ISSUE], { approval: "needs-approval" });
		});
		await run.step();
		await run.step();
		await run.step(600_000);
		expect(run.checks()).toBe(1);
		expect(run.calls.filter(call => call.startsWith("take"))).toEqual([]);
		expect(run.logs.at(-1)).toContain("Paused");
	});

	test("a failed check waits longer each time", async () => {
		const run = harness([listedBot("bug-fixer", { everyMs: 60_000 })]);
		run.answerChecks(async () => ({ outcome: "failed", reason: "offline", message: "Could not reach GitHub." }));
		await run.step();
		await run.step();
		await run.step(60_000);
		expect(run.checks()).toBe(2);
		await run.step(60_000);
		expect(run.checks()).toBe(2);
		await run.step(60_000);
		expect(run.checks()).toBe(3);
	});

	test("a Timber without bots for apps stops every bot of the repository", async () => {
		const run = harness([listedBot("bug-fixer", { everyMs: 60_000 })]);
		await run.step();
		await run.step();
		run.setList({ state: "unsupported" });
		run.runner.sync(TIMBER);
		await run.step();
		await run.step(600_000);
		expect(run.checks()).toBe(1);
	});

	test("a bot turned off and on during a take keeps what the take did, and the next check waits for it", async () => {
		const bot = listedBot("bug-fixer", { everyMs: 60_000, cap: 1 });
		const run = harness([bot]);
		run.answerChecks(async () => found(bot, [ISSUE]));
		let answer: (take: BotTake) => void = () => {};
		run.answerTakes(() => new Promise(resolve => answer = resolve));
		await run.step();
		await run.step();
		expect(run.calls.filter(call => call.startsWith("take"))).toEqual(["take bug-fixer 88"]);
		run.setList({ state: "listed", slack: true, bots: [{ ...bot, on: false }] });
		run.runner.sync(TIMBER);
		await run.step();
		run.setList({ state: "listed", slack: true, bots: [bot] });
		run.runner.sync(TIMBER);
		await run.step();
		await run.step(60_000);
		// No second check while the take is on its way.
		expect(run.checks()).toBe(1);
		answer(taken("88"));
		await run.settle();
		await run.step();
		expect(run.took).toEqual(["bug-fixer 88"]);
		expect(run.checks()).toBe(2);
	});

	test("a claimed event that failed is logged, and the take still counts", async () => {
		const run = harness([listedBot("bug-fixer")]);
		run.answerChecks(async () => found(listedBot("bug-fixer"), [ISSUE]));
		run.answerTakes(async key => ({ ...(taken(key) as Extract<BotTake, { outcome: "taken" }>), update: { outcome: "failed", reason: "forbidden", message: "No transition to In Progress.", detail: null } }));
		await run.step();
		await run.step();
		expect(run.took).toEqual(["bug-fixer 88"]);
		expect(run.logs).toContain("bug-fixer: The claimed event of 88 did not finish: No transition to In Progress.");
	});

	test("stop ends every timer, and a take on its way starts nothing after it", async () => {
		const bot = listedBot("bug-fixer", { everyMs: 60_000 });
		const run = harness([bot]);
		run.answerChecks(async () => found(bot, [ISSUE]));
		let answer: (take: BotTake) => void = () => {};
		run.answerTakes(() => new Promise(resolve => answer = resolve));
		await run.step();
		await run.step();
		run.runner.stop();
		answer(taken("88"));
		await run.settle();
		await run.step(600_000);
		expect(run.took).toEqual([]);
		expect(run.checks()).toBe(1);
	});

	test("a stale digest stops the takes and reads the list again", async () => {
		const run = harness([listedBot("bug-fixer", { cap: 2 })]);
		run.answerChecks(async () => found(listedBot("bug-fixer"), [ISSUE, OTHER]));
		run.answerTakes(async key => ({ outcome: "stale-digest", bot: "bug-fixer", key, message: "The bot file changed since it was approved." }));
		await run.step();
		await run.step();
		expect(run.calls.filter(call => call.startsWith("take"))).toEqual(["take bug-fixer 88"]);
		expect(run.calls.filter(call => call.startsWith("list")).length).toBeGreaterThanOrEqual(2);
	});
});

describe("the runner's Slack queue (issue 673)", () => {
	const waiting = (issue: BotIssue, state: SlackWaiting["state"] = "new"): SlackWaiting => ({ ...issue, state });

	test("an issue Slack made is taken with --slack, its title and link, before the check, and the log shows --slack", async () => {
		const run = harness([listedBot("bug-fixer", { cap: 2 })]);
		run.setQueue([waiting(ISSUE)]);
		await run.step();
		expect(run.calls.filter(call => !call.startsWith("list"))).toEqual(["taking 88", `take bug-fixer 88 --slack "${ISSUE.title}"`, "check bug-fixer [12]"]);
		expect(run.took).toEqual(["bug-fixer 88"]);
		expect(run.logs.find(line => line.includes("Taking 88"))).toContain(" --slack -- bug-fixer 88");
	});

	test("with the cap full each issue is queued once, behind the running worktrees and the issues before it, and taken once a slot frees", async () => {
		let running = 1;
		const run = harness([listedBot("bug-fixer", { cap: 1 })], { running: () => running });
		run.setQueue([waiting(ISSUE), waiting(OTHER)]);
		await run.step();
		expect(run.told).toEqual(["queued 88 behind 1", "queued 89 behind 2"]);
		expect(run.calls.some(call => call.startsWith("take "))).toBe(false);
		// Asked again while full: nothing more is said.
		run.runner.slack(TIMBER, "bug-fixer");
		await run.settle();
		expect(run.told).toHaveLength(2);
		// The worktree finished: asked by the store, the oldest is taken at once, not at the next check.
		running = 0;
		run.answerTakes(async key => {
			running += 1;
			return taken(key);
		});
		run.runner.slack(TIMBER, "bug-fixer");
		await run.settle();
		expect(run.calls.filter(call => call.startsWith("take "))).toEqual([`take bug-fixer 88 --slack "${ISSUE.title}"`]);
		expect(run.checks()).toBe(1);
	});

	test("asked while a check runs, the queue waits for it and is taken right after: never two at once", async () => {
		const run = harness([listedBot("bug-fixer", { cap: 2 })]);
		let answer!: (check: BotCheck) => void;
		run.answerChecks(() => new Promise(resolve => answer = resolve));
		await run.step();
		run.setQueue([waiting(ISSUE)]);
		run.runner.slack(TIMBER, "bug-fixer");
		await run.settle();
		expect(run.calls.some(call => call.startsWith("take "))).toBe(false);
		answer(found(listedBot("bug-fixer"), []));
		await run.settle();
		expect(run.calls.filter(call => call.startsWith("take "))).toEqual([`take bug-fixer 88 --slack "${ISSUE.title}"`]);
	});

	test("a check due while the queue is being taken runs once the take ended, and the timer goes on", async () => {
		const run = harness([listedBot("bug-fixer", { cap: 2, everyMs: 60_000 })]);
		await run.step();
		expect(run.checks()).toBe(1);
		let release!: (take: BotTake) => void;
		run.answerTakes(() => new Promise(resolve => release = resolve));
		run.setQueue([waiting(ISSUE)]);
		run.runner.slack(TIMBER, "bug-fixer");
		await run.settle();
		await run.step(60_000);
		expect(run.checks()).toBe(1);
		release(taken("88"));
		await run.settle();
		await run.step();
		expect(run.checks()).toBe(2);
		await run.step(60_000);
		expect(run.checks()).toBe(3);
	});

	test("a Slack call while a bot turned off and on is still ending its old run waits for it, and its checks go on", async () => {
		const bot = listedBot("bug-fixer", { everyMs: 60_000, cap: 2 });
		const run = harness([bot]);
		run.answerChecks(async () => found(bot, [OTHER]));
		let answer: (take: BotTake) => void = () => {};
		run.answerTakes(() => new Promise(resolve => answer = resolve));
		await run.step();
		run.setList({ state: "listed", slack: true, bots: [{ ...bot, on: false }] });
		run.runner.sync(TIMBER);
		await run.step();
		run.setList({ state: "listed", slack: true, bots: [bot] });
		run.runner.sync(TIMBER);
		await run.step();
		run.setQueue([waiting(ISSUE)]);
		run.runner.slack(TIMBER, "bug-fixer");
		await run.settle();
		// Never two takes at once: the queue waits for the old run's take.
		expect(run.calls.filter(call => call.startsWith("take "))).toEqual(["take bug-fixer 89"]);
		run.answerTakes(async key => taken(key));
		answer(taken("89"));
		await run.settle();
		await run.step();
		expect(run.calls.filter(call => call.startsWith("take "))).toEqual(["take bug-fixer 89", `take bug-fixer 88 --slack "${ISSUE.title}"`, "take bug-fixer 89"]);
		expect(run.checks()).toBe(2);
		await run.step(60_000);
		expect(run.checks()).toBe(3);
	});

	test("a take claimed meanwhile or refused goes back to the store, and a refusal stops the rest", async () => {
		const run = harness([listedBot("bug-fixer", { cap: 2 })]);
		run.setQueue([waiting(ISSUE), waiting(OTHER)]);
		run.answerTakes(async key => key === "88"
			? { outcome: "already-claimed", bot: "bug-fixer", key, update: null }
			: { outcome: "not-approved", message: "bug-fixer is off on this machine. Nothing was run." });
		await run.step();
		expect(run.told).toEqual(["untaken 88 already-claimed", "untaken 89 not-approved"]);
		expect(run.checks()).toBe(0);
	});

	test("a failed take goes to the store for the skip list, as a check's does", async () => {
		const run = harness([listedBot("bug-fixer", { cap: 2 })]);
		run.setQueue([waiting(ISSUE)]);
		run.answerTakes(async key => ({ outcome: "failed", reason: "failed", message: `Could not claim ${key}.`, worktree: null, released: true, update: null }));
		await run.step();
		expect(run.failed).toEqual(["bug-fixer 88"]);
		expect(run.told).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// Through the store, over the mock engine

/** Wait until something holds, running whatever the store set to run now (each check is set once the list read before it answered). */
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

/** Replace a sample bot's settings, then approve and turn it on, as the person would in the Bots view. */
async function turnOn(engine: ReturnType<typeof createMockEngine>, name: string, settings: Partial<BotSettings> = {}) {
	const sample = sampleBots(TIMBER);
	const bots = (sample.state === "listed" ? sample.bots : []).map(bot => bot.name === name && bot.settings !== null ? { ...bot, settings: { ...bot.settings, ...settings } } : bot);
	engine.setBots(TIMBER, { state: "listed", slack: true, bots });
	const listed = await engine.listBots(TIMBER);
	const bot = (listed.state === "listed" ? listed.bots : []).find(each => each.name === name)!;
	await engine.approveBot(TIMBER, name, bot.digest, bot.workflowDigest);
	await engine.setBotEnabled(TIMBER, name, true);
}

const sessionsIn = (store: ReturnType<typeof createAppStore>, path: string) => {
	const id = store.getState().repositories[0]!.worktrees.find(worktree => worktree.path === path)?.id;
	return store.getState().terminals.filter(session => session.worktree === id);
};
const linksOf = (engine: ReturnType<typeof createMockEngine>) => engine.botWorktrees().worktrees[TIMBER] ?? [];

describe("the runner in the store, over the mock engine", () => {
	test("a start bot takes an issue and starts its agent with the prompt: instructions, then the key, title, and link", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "bug-fixer");
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await until(() => linksOf(engine).some(link => link.started), "the agent started");
		const [link] = linksOf(engine);
		expect(link).toMatchObject({ bot: "bug-fixer", key: "88", title: ISSUE.title, url: ISSUE.url, started: true });
		await until(() => sessionsIn(store, link!.worktree).length === 1, "the session is listed");
		const [session] = sessionsIn(store, link!.worktree);
		expect(session!.name).toBe("Claude Code");
		await until(() => engine.promptsSentTo(session!.id).length === 1, "the prompt was sent");
		expect(engine.promptsSentTo(session!.id)).toEqual([`You fix small bugs. Reproduce with a failing test first.\n\n88: Fix crash on resize\n${ISSUE.url}`]);
		// Its worktree has the bot's badge, and the runner never selected it.
		expect(botOfWorktree(store.getState(), TIMBER, link!.worktree)).toBe("bug-fixer");
		expect(store.getState().selection?.worktree).not.toBe(store.getState().repositories[0]!.worktrees.find(worktree => worktree.path === link!.worktree)!.id);
		const log = store.getState().bots[TIMBER]!.log["bug-fixer"]!.map(entry => entry.text);
		expect(log).toContain("Took 88 into 88-issue-1.");
		expect(log).toContain("Started the agent for 88.");
		stop();
	});

	test("at the pr level the prompt also asks the agent to commit", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "bug-fixer", { level: "pr" });
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await until(() => linksOf(engine).some(link => link.started), "the agent started");
		const [session] = sessionsIn(store, linksOf(engine)[0]!.worktree);
		await until(() => engine.promptsSentTo(session!.id).length === 1, "the prompt was sent");
		expect(engine.promptsSentTo(session!.id)[0]!.endsWith(`\n\n${BOT_COMMIT_LINE}`)).toBe(true);
		stop();
	});

	test("a stage bot only creates the worktree and adds a staged item, with a desktop notice", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "bug-fixer", { level: "stage" });
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await until(() => (store.getState().bots[TIMBER]?.needsYou ?? []).some(item => item.kind === "staged"), "a staged item");
		const [link] = linksOf(engine);
		expect(link!.started).toBe(false);
		expect(sessionsIn(store, link!.worktree)).toEqual([]);
		expect(store.getState().bots[TIMBER]!.needsYou).toEqual([{ bot: "bug-fixer", key: "88", kind: "staged", detail: ISSUE.title, worktree: link!.worktree, url: ISSUE.url }]);
		expect(engine.botNotices().map(notice => notice.title)).toEqual(["bug-fixer staged #88"]);
		expect(engine.botCalls().some(call => call.method === "startBotAgent")).toBe(false);
		// Start agent sends the bot's prompt, and the item goes.
		await store.startBotItem(TIMBER, store.getState().bots[TIMBER]!.needsYou[0]!, { cols: 80, rows: 24 });
		await until(() => sessionsIn(store, link!.worktree).length === 1, "the agent started");
		const [session] = sessionsIn(store, link!.worktree);
		await until(() => engine.promptsSentTo(session!.id).length === 1, "the prompt was sent");
		expect(engine.promptsSentTo(session!.id)[0]).toContain("88: Fix crash on resize");
		expect(store.getState().bots[TIMBER]!.needsYou).toEqual([]);
		stop();
	});

	test("a take with skipped setup runs the setup session first, then the agent", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "bug-fixer");
		engine.setBotSetupSkipped(true);
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await until(() => linksOf(engine).some(link => link.started), "the agent started");
		await until(() => sessionsIn(store, linksOf(engine)[0]!.worktree).length === 2, "both sessions are listed");
		// Setup ran first, and went on as a shell once it ended (issue 885).
		expect(sessionsIn(store, linksOf(engine)[0]!.worktree).map(session => session.endedSetup !== undefined ? "setup" : session.kind)).toEqual(["setup", "agent"]);
		stop();
	});

	test("a notify bot raises one notice per match, and not again while it still matches", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "review-watcher");
		engine.setBotIssues(TIMBER, "review-watcher", [ISSUE]);
		clock.advance(0);
		await until(() => engine.botNotices().length === 1, "a notice");
		expect(engine.botNotices()[0]).toMatchObject({ bot: "review-watcher", key: "88", title: "review-watcher found #88", body: ISSUE.title });
		expect(store.getState().bots[TIMBER]!.needsYou).toEqual([{ bot: "review-watcher", key: "88", kind: "notify", detail: ISSUE.title, worktree: null, url: ISSUE.url }]);
		clock.advance(600_000);
		await until(() => engine.botCalls().filter(call => call.method === "checkBot").length === 2, "a second check");
		await Bun.sleep(5);
		expect(engine.botNotices()).toHaveLength(1);
		expect(engine.botCalls().some(call => call.method === "takeBot")).toBe(false);
		stop();
	});

	test(`past ${BOT_NOTICE_LIMIT} matches at once, one more notice says how many others there are`, async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "review-watcher");
		engine.setBotIssues(TIMBER, "review-watcher", [1, 2, 3, 4, 5].map(key => ({ key: `${key}`, title: `Issue ${key}`, url: `https://github.com/example/timber/issues/${key}` })));
		clock.advance(0);
		await until(() => engine.botNotices().length === 4, "four notices");
		expect(engine.botNotices().at(-1)!.title).toBe("review-watcher: 2 more need you");
		expect(store.getState().bots[TIMBER]!.needsYou).toHaveLength(5);
		stop();
	});

	test("a failed take puts the key on the skip list, kept by the engine, with a take-failed item", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "bug-fixer");
		engine.endBotTakes("failed");
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await until(() => (store.getState().bots[TIMBER]?.skip["bug-fixer"] ?? []).includes("88"), "the key is skipped");
		expect(engine.botWorktrees().skips[TIMBER]).toEqual([{ bot: "bug-fixer", key: "88" }]);
		const [item] = store.getState().bots[TIMBER]!.needsYou;
		expect(item).toMatchObject({ bot: "bug-fixer", key: "88", kind: "take-failed", url: ISSUE.url });
		expect(item!.detail).toContain("already exists");
		// The next check leaves it out, until Retry.
		clock.advance(300_000);
		await until(() => engine.botCalls().filter(call => call.method === "checkBot").length === 2, "a second check");
		await Bun.sleep(5);
		expect(engine.botCalls().filter(call => call.method === "takeBot")).toHaveLength(1);
		store.retryBotKey(TIMBER, "bug-fixer", "88");
		await until(() => engine.botWorktrees().skips[TIMBER] === undefined, "the engine forgot the key");
		stop();
	});

	test("a bot that names an agent not in Settings starts none, never another, and stages its worktree with why", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "bug-fixer", { agent: "Nobody" });
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await until(() => (store.getState().bots[TIMBER]?.needsYou ?? []).length === 1, "an item");
		const [link] = linksOf(engine);
		expect(link!.started).toBe(false);
		expect(sessionsIn(store, link!.worktree)).toEqual([]);
		expect(store.getState().bots[TIMBER]!.needsYou[0]).toMatchObject({ kind: "staged", detail: "bug-fixer names the agent Nobody, which is not in Settings, Agents. No agent started." });
		expect(store.getState().bots[TIMBER]!.log["bug-fixer"]!.at(-1)!.text).toContain("No agent started for 88");
		stop();
	});

	test("the cap counts running bot worktrees, and a finished agent frees its slot", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "bug-fixer", { cap: 1 });
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await until(() => linksOf(engine).some(link => link.started), "the agent started");
		engine.setBotIssues(TIMBER, "bug-fixer", [OTHER]);
		clock.advance(300_000);
		await until(() => engine.botCalls().filter(call => call.method === "checkBot").length === 2, "a second check");
		await Bun.sleep(5);
		expect(engine.botCalls().filter(call => call.method === "takeBot")).toHaveLength(1);
		// The agent ends: its slot is free at the next check.
		const [session] = sessionsIn(store, linksOf(engine)[0]!.worktree);
		await store.closeTerminal(session!.id);
		await until(() => sessionsIn(store, linksOf(engine)[0]!.worktree).length === 0, "the session closed");
		clock.advance(300_000);
		await until(() => engine.botCalls().filter(call => call.method === "takeBot").length === 2, "a second take");
		stop();
	});

	test("after a restart, the badge, the cap count, and a staged worktree's item come back from the engine's records", async () => {
		const engine = createMockEngine();
		const first = await startedStore(engine);
		await turnOn(engine, "bug-fixer", { level: "stage", cap: 1 });
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		first.clock.advance(0);
		await until(() => linksOf(engine).length === 1, "a take");
		first.stop();
		const [link] = linksOf(engine);
		engine.setBotIssues(TIMBER, "bug-fixer", [OTHER]);
		const second = await startedStore(engine);
		second.clock.advance(0);
		await until(() => (second.store.getState().bots[TIMBER]?.needsYou ?? []).length === 1, "the staged item is back");
		expect(second.store.getState().bots[TIMBER]!.needsYou[0]).toMatchObject({ kind: "staged", key: "88", worktree: link!.worktree });
		expect(botOfWorktree(second.store.getState(), TIMBER, link!.worktree)).toBe("bug-fixer");
		await until(() => engine.botCalls().filter(call => call.method === "checkBot").length === 2, "the second store checked");
		await Bun.sleep(5);
		// Cap 1, and the staged worktree still counts: nothing more is taken.
		expect(engine.botCalls().filter(call => call.method === "takeBot")).toHaveLength(1);
		second.stop();
	});

	test("what the Bots view shows is shared for the phones, and a phone's switch is followed by the row and the runner (issue 917)", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "bug-fixer");
		const shown = async () => {
			const overview = await engine.readBotOverview(TIMBER);
			return overview.state === "listed" ? overview.bots.find(bot => bot.name === "bug-fixer") : undefined;
		};
		const untilShown = async (holds: (row: NonNullable<Awaited<ReturnType<typeof shown>>>) => boolean, what: string) => {
			for (let round = 0; round < 400; round += 1) {
				const row = await shown();
				if (row !== undefined && holds(row)) return;
				clock.advance(0);
				await Bun.sleep(5);
			}
			throw new Error(`Never happened: ${what}`);
		};
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await untilShown(row => row.worktrees.length === 1, "the worktree it works in is shared");
		expect(await shown()).toMatchObject({ on: true, state: "on", worktrees: [{ key: "88", title: ISSUE.title }], last: { text: expect.any(String) } });
		// A phone turns it off: the main process saves it and has the window read again.
		await engine.setBotEnabled(TIMBER, "bug-fixer", false);
		engine.announceBotsChange(TIMBER);
		await untilShown(row => row.state === "off", "the window shows it off");
		const list = store.getState().bots[TIMBER]!.list;
		expect(list?.state === "listed" && list.bots.find(bot => bot.name === "bug-fixer")?.on).toBe(false);
		const checks = () => engine.botCalls().filter(call => call.method === "checkBot").length;
		const before = checks();
		// And on again: it checks at once.
		await engine.setBotEnabled(TIMBER, "bug-fixer", true);
		engine.announceBotsChange(TIMBER);
		await untilShown(row => row.state === "on", "the window shows it on");
		clock.advance(0);
		await until(() => checks() > before, "a check");
		stop();
	});

	test("a dismissed staged item stays dismissed when the list is read again", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await turnOn(engine, "bug-fixer", { level: "stage" });
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await until(() => (store.getState().bots[TIMBER]?.needsYou ?? []).length === 1, "a staged item");
		store.dismissBotItem(TIMBER, "bug-fixer", "88");
		await store.readBots(TIMBER);
		await store.reloadRepository(TIMBER);
		await store.readBots(TIMBER);
		expect(store.getState().bots[TIMBER]!.needsYou).toEqual([]);
		stop();
	});

	test("a bot whose agent its provider keeps from starting by itself stages the worktree and says why; Start agent starts it", async () => {
		const { engine, store, clock, stop } = await startedStore();
		await engine.savePreferences({ ...store.getState().preferences, agents: [{ name: "Grok", command: "grok" }] });
		await turnOn(engine, "bug-fixer");
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		clock.advance(0);
		await until(() => (store.getState().bots[TIMBER]?.needsYou ?? []).length === 1, "a staged item");
		const [link] = linksOf(engine);
		const [item] = store.getState().bots[TIMBER]!.needsYou;
		expect([item!.kind, item!.key]).toEqual(["staged", "88"]);
		expect(item!.detail).toContain("Timber cannot start Grok by itself.");
		expect(store.getState().bots[TIMBER]!.log["bug-fixer"]!.map(entry => entry.text)).toContain(`No agent started for 88: ${item!.detail}`);
		expect(link!.started).toBe(false);
		expect(sessionsIn(store, link!.worktree)).toEqual([]);
		await store.startBotItem(TIMBER, item!, { cols: 80, rows: 24 });
		await until(() => sessionsIn(store, link!.worktree).length === 1, "the agent started");
		expect(store.getState().bots[TIMBER]!.needsYou).toEqual([]);
		stop();
	});

	test("the engine refuses to start a bot agent in a worktree no bot took, or for a bot no longer approved", async () => {
		const { engine, stop } = await startedStore();
		expect(await engine.startBotAgent({ repository: TIMBER, worktree: "/work/timber-worktrees/feat-github-issue-lookup", cols: 80, rows: 24 })).toMatchObject({ outcome: "failed" });
		await turnOn(engine, "bug-fixer", { level: "stage" });
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		await engine.checkBot(TIMBER, "bug-fixer", []);
		const take = await engine.takeBot(TIMBER, "bug-fixer", "88");
		const path = take.outcome === "taken" ? take.worktree.path : "";
		await turnOn(engine, "bug-fixer", { level: "stage", instructions: "Changed." });
		await engine.approveBot(TIMBER, "bug-fixer", "0".repeat(64), "0".repeat(64));
		expect(await engine.startBotAgent({ repository: TIMBER, worktree: path, cols: 80, rows: 24 })).toMatchObject({ outcome: "failed", message: expect.stringContaining("changed since it was approved") });
		stop();
	});
});
