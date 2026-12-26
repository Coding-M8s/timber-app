import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { SAMPLE_SLACK_APP, sampleBots } from "../src/mainview/engine/mock-bots";
import { type BotWork, createBotWork } from "../src/mainview/store/bot-work";
import { type BotsView, emptyBotsView, withBotItem, withBotList } from "../src/mainview/store/bots-state";
import type { AppState } from "../src/mainview/store/state";
import type { BotIssue, BotSettings } from "../src/shared/bots";
import type { SlackCall } from "../src/shared/slack-events";
import { manualClock } from "./support/clock";

/**
 * The bots that run by themselves (#1292), without the store: a small
 * stand-in window over the mock engine. Taking, staging, restarts, and the
 * cap, and that each end of a step reaches the log, the item, and the Slack
 * thread in that order. The words themselves are tested in bot-runner,
 * bot-lifecycle, and slack-items.
 */

const TIMBER = "/work/timber";
const BOT = SAMPLE_SLACK_APP.bot;
const ISSUE: BotIssue = { key: "88", title: "Fix crash on resize", url: "https://github.com/example/timber/issues/88" };

type Engine = ReturnType<typeof createMockEngine>;

const call = (text: string, ts = "1700000000.000100"): SlackCall => ({ repository: TIMBER, bot: BOT, mode: "issue", caller: "U0MOCK0002", channel: "C0SECURITY", ts, threadTs: ts, text, permalink: null, teammate: false });

let pumped: ReturnType<typeof manualClock> | null = null;
const until = async (holds: () => boolean, what: string) => {
	for (let round = 0; round < 400; round += 1) {
		if (holds()) return;
		pumped?.advance(0);
		await Bun.sleep(1);
	}
	throw new Error(`Never: ${what}`);
};

/** Change a sample bot's settings, then approve and turn it on. */
async function turnOn(engine: Engine, name: string, settings: Partial<BotSettings> = {}) {
	const sample = sampleBots(TIMBER);
	const bots = (sample.state === "listed" ? sample.bots : []).map(bot => bot.name === name && bot.settings !== null ? { ...bot, settings: { ...bot.settings, ...settings } } : bot);
	engine.setBots(TIMBER, { state: "listed", slack: true, bots });
	const listed = await engine.listBots(TIMBER);
	const bot = (listed.state === "listed" ? listed.bots : []).find(each => each.name === name)!;
	await engine.approveBot(TIMBER, name, bot.digest, bot.workflowDigest);
	await engine.setBotEnabled(TIMBER, name, true);
}

/** The log lines a change added. */
function newLines(before: BotsView, after: BotsView): string[] {
	const logged = new Set(Object.values(before.log).flat());
	return Object.entries(after.log).flatMap(([bot, entries]) => entries.filter(entry => !logged.has(entry)).map(entry => `log ${bot}: ${entry.text}`));
}

/** The items a change raised or put away. */
function itemChanges(before: BotsView, after: BotsView): string[] {
	const raised = after.needsYou.filter(item => !before.needsYou.includes(item)).map(item => `item ${item.kind} ${item.key}`);
	const gone = before.needsYou.filter(item => !after.needsYou.some(each => each.key === item.key && each.bot === item.bot));
	return [...raised, ...gone.map(item => `put away ${item.key}`)];
}

/** What the store gives the bots, and every log line, item change, and thread line in the order they happened. */
async function startedWork(engine: Engine, records: Engine["botRecords"] = repository => engine.botRecords(repository)) {
	const clock = manualClock();
	pumped = clock;
	const events: string[] = [];
	let state: Pick<AppState, "repositories" | "bots" | "terminals" | "pullRequests" | "timber"> = {
		repositories: await engine.listRepositories(), bots: {}, terminals: await engine.listTerminals(), pullRequests: {},
		timber: { known: true, status: await engine.timberStatus() },
	};
	const change = (repository: string, edit: (view: BotsView | undefined) => BotsView) => {
		const before = state.bots[repository];
		const after = edit(before);
		state = { ...state, bots: { ...state.bots, [repository]: after } };
		events.push(...newLines(before ?? emptyBotsView(), after), ...itemChanges(before ?? emptyBotsView(), after));
	};
	const work: BotWork = createBotWork({
		engine: {
			...engine,
			botRecords: records,
			slackReply: (repository, bot, thread, text) => {
				events.push(`thread: ${text}`);
				return engine.slackReply(repository, bot, thread, text);
			},
		},
		schedule: clock.schedule,
		state: () => state,
		change,
		async readBots(repository) {
			const list = await engine.listBots(repository);
			change(repository, view => withBotList(view, list));
			await work.readRecords(repository);
			work.listed(repository, list);
			return list;
		},
		async reloadRepository() {
			state = { ...state, repositories: await engine.listRepositories() };
		},
		async refreshPullRequests(repository) {
			const list = await engine.readPullRequests(repository);
			state = { ...state, pullRequests: { ...state.pullRequests, [repository]: list } };
		},
		openSession: (request, ask) => (ask ?? (() => engine.openTerminal(request)))(),
	});
	const stops = [
		engine.onTerminalChanged(heard => {
			const before = state.terminals.find(session => session.id === heard.id);
			const others = state.terminals.filter(session => session.id !== heard.id);
			state = { ...state, terminals: heard.session === null ? others : [...others, heard.session] };
			work.sessionChanged(heard.session ?? before);
		}),
		engine.onSlackCall(heard => void work.slackCall(heard)),
	];
	work.start();
	return {
		work, clock, events, change,
		items: () => state.bots[TIMBER]?.needsYou ?? [],
		sessionIn(path: string) {
			const id = state.repositories[0]!.worktrees.find(worktree => worktree.path === path)?.id;
			return state.terminals.find(session => session.worktree === id);
		},
		stop() {
			work.stop();
			for (const stop of stops) stop();
		},
	};
}

/** A window whose `name` bot runs, with its first check done. */
async function running(name: string, settings: Partial<BotSettings> = {}, engine = createMockEngine()) {
	await turnOn(engine, name, settings);
	const window = await startedWork(engine);
	await until(() => checks(engine) === 1, "the bot checked");
	return { engine, ...window };
}

const checks = (engine: Engine) => engine.botCalls().filter(each => each.method === "checkBot").length;
const takes = (engine: Engine) => engine.botCalls().filter(each => each.method === "takeBot").map(each => each.args[1]);
const linksOf = (engine: Engine) => engine.botWorktrees().worktrees[TIMBER] ?? [];
const thread = (events: readonly string[], line: string) => events.some(event => event.startsWith(`thread: ${line}`));

/** The events that end a step, from the first that starts so. */
const endOfStep = (events: readonly string[], first: string) => {
	const from = events.findIndex(event => event.startsWith(first));
	return from < 0 ? [] : events.slice(from).filter((event, index) => index === 0 || /^(item |put away |thread: )/.test(event));
};

describe("each end of a step: the log, then the item, then the thread", () => {
	test("a take whose agent started", async () => {
		const { engine, events, items, stop } = await running(BOT);
		engine.callSlackBot(call("Broken"));
		await until(() => thread(events, "Agent started"), "the agent started");
		expect(takes(engine)).toEqual(["101"]);
		expect(endOfStep(events, `log ${BOT}: Started the agent`)).toEqual([`log ${BOT}: Started the agent for 101.`, "thread: Agent started on 101."]);
		expect(items()).toEqual([]);
		stop();
	});

	test("a stage bot's take stages the worktree", async () => {
		const { engine, events, items, stop } = await running(BOT, { level: "stage" });
		engine.callSlackBot(call("Broken"));
		await until(() => thread(events, "Worktree ready"), "the worktree is ready");
		expect(endOfStep(events, "item staged")).toEqual(["item staged 101", "thread: Worktree ready for 101; it waits for someone to start the agent."]);
		expect(items()).toMatchObject([{ kind: "staged", key: "101", worktree: linksOf(engine)[0]!.worktree }]);
		expect(engine.botCalls().some(each => each.method === "startBotAgent")).toBe(false);
		stop();
	});

	test("a take no agent started for, then the person's Start agent", async () => {
		const { engine, work, events, items, stop } = await running(BOT);
		engine.callSlackBot({ ...call("Broken"), teammate: true });
		await until(() => thread(events, "Needs a person"), "the thread heard why");
		const ended = endOfStep(events, `log ${BOT}: No agent started`);
		expect(ended.map(event => event.split(":")[0])).toEqual([`log ${BOT}`, "item staged 101", "thread"]);
		const [item] = items();
		const worktree = linksOf(engine)[0]!.worktree;
		expect(await work.startAgent(TIMBER, item!, worktree, null)).toMatchObject({ ok: true });
		await until(() => thread(events, "Agent started"), "the agent started");
		expect(endOfStep(events, `log ${BOT}: Started the agent`)).toEqual([`log ${BOT}: Started the agent for 101.`, "put away 101", "thread: Agent started on 101."]);
		stop();
	});

	test("a failed take", async () => {
		const { engine, events, items, stop } = await running(BOT);
		engine.endBotTakes("failed");
		engine.callSlackBot(call("Broken"));
		await until(() => thread(events, "Failed"), "the thread heard why");
		const ended = endOfStep(events, `log ${BOT}: Could not take 101`);
		expect(ended.map(event => event.split(":")[0])).toEqual([`log ${BOT}`, "item take-failed 101", "thread"]);
		expect(items()).toMatchObject([{ kind: "take-failed", key: "101" }]);
		expect(engine.botWorktrees().skips[TIMBER]).toEqual([{ bot: BOT, key: "101" }]);
		stop();
	});

	test("an opened pull request puts the issue's item away, then tells the thread", async () => {
		const { engine, events, change, sessionIn, stop } = await running(BOT, { level: "pr" });
		engine.callSlackBot(call("Broken"));
		await until(() => thread(events, "Agent started"), "the agent started");
		const link = linksOf(engine)[0]!;
		change(TIMBER, view => withBotItem(view, { bot: BOT, key: "101", kind: "no-commits", detail: "none yet", worktree: link.worktree, url: link.url }));
		engine.agentStatus(sessionIn(link.worktree)!.id, "state=done");
		await until(() => thread(events, "Pull request:"), "the thread heard of the pull request");
		const ended = endOfStep(events, `log ${BOT}: Opened pull request`).slice(0, 3);
		expect(ended.map(event => event.split(":")[0])).toEqual([`log ${BOT}`, "put away 101", "thread"]);
		expect(ended[2]).toStartWith("thread: Pull request: ");
		stop();
	});
});

describe("restarts and the cap", () => {
	test("after a restart a staged worktree's item comes back and it still counts against the cap; a skipped one gets none", async () => {
		const first = await running("bug-fixer", { level: "stage", cap: 1 });
		const { engine } = first;
		engine.setBotIssues(TIMBER, "bug-fixer", [ISSUE]);
		first.clock.advance(600_000);
		await until(() => first.items().length === 1, "a staged item");
		first.stop();
		const [link] = linksOf(engine);
		engine.setBotIssues(TIMBER, "bug-fixer", [{ ...ISSUE, key: "89" }]);

		const before = checks(engine);
		const second = await startedWork(engine);
		await until(() => checks(engine) > before && second.items().length === 1, "the staged item is back");
		expect(second.items()).toMatchObject([{ kind: "staged", key: "88", worktree: link!.worktree }]);
		await Bun.sleep(5);
		expect(takes(engine)).toEqual(["88"]);
		second.stop();

		const third = await startedWork(engine, async repository => ({ ...await engine.botRecords(repository), skip: { "bug-fixer": ["88"] } }));
		await third.work.readRecords(TIMBER);
		expect(third.items()).toEqual([]);
		third.stop();
	});

	test("an issue left being taken is not taken again when a recorded worktree shows it ran, also one removed since", async () => {
		const engine = createMockEngine();
		await turnOn(engine, BOT);
		// The call marks the thread as one the bot may keep an item and reply in; no window hears it.
		engine.callSlackBot(call("Broken"));
		const issue = { key: "101", title: "Broken", url: "https://github.com/example/timber/issues/101" };
		await engine.putSlackItem(TIMBER, { ...issue, bot: BOT, channel: "C0SECURITY", threadTs: "1700000000.000100", state: "taking", note: null, teammate: false });
		const removed = { ...issue, bot: BOT, worktree: "/work/timber-worktrees/101-removed", branch: "101-removed", started: true };
		const { events, stop } = await startedWork(engine, async repository => ({ ...await engine.botRecords(repository), worktrees: [removed] }));
		await until(() => thread(events, "Needs a person: The app stopped while it was taking 101."), "the person is asked to look");
		expect(takes(engine)).toEqual([]);
		stop();
	});

	test("an issue past the cap waits, and is taken once the running agent ended, not at the next check", async () => {
		const { engine, events, sessionIn, stop } = await running(BOT, { cap: 1 });
		engine.callSlackBot(call("First", "1.1"));
		await until(() => thread(events, "Agent started"), "the first was taken");
		engine.callSlackBot(call("Second", "2.2"));
		await until(() => thread(events, "Queued behind 1."), "the second was queued");
		expect(takes(engine)).toEqual(["101"]);
		engine.endTerminal(sessionIn(linksOf(engine)[0]!.worktree)!.id, 0);
		await until(() => takes(engine).length === 2, "the second was taken");
		expect(takes(engine)).toEqual(["101", "102"]);
		expect(checks(engine)).toBe(1);
		stop();
	});
});
