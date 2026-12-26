import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSettingsHolder } from "../src/bun/settings";
import { createSavedSlackItems } from "../src/bun/slack-items";
import { createMockEngine } from "../src/mainview/engine/mock";
import { SAMPLE_SLACK_APP, sampleBots } from "../src/mainview/engine/mock-bots";
import { createSlackItems } from "../src/mainview/store/slack-items";
import { createAppStore } from "../src/mainview/store/store";
import type { BotSettings } from "../src/shared/bots";
import { parseSettings, serializeSettings } from "../src/shared/settings";
import type { SlackCall } from "../src/shared/slack-events";
import { type SlackItem, readSlackItems, slackIssueRequest, slackReplies, slackStepped, withSlackItem, withoutSlackItem } from "../src/shared/slack-items";
import { manualClock } from "./support/clock";
import { TEAMMATE_ASKED } from "../src/shared/agent-rules";

/**
 * Issue mode (issue 673): a Slack call to an `issue` bot makes the issue,
 * replies with its key, takes it with `--slack` within the bot's cap or
 * queues it, and says each step in the call's thread once. First the pure
 * parts, then the main process's saved items, then the store over the mock
 * engine, across a restart.
 */

const TIMBER = "/work/timber";
const BOT = SAMPLE_SLACK_APP.bot;
const PERMALINK = "https://example.slack.com/archives/C0SECURITY/p1700000000000100";
const ITEM: SlackItem = { bot: BOT, key: "101", url: "https://github.com/example/timber/issues/101", title: "The login page is broken", channel: "C0SECURITY", threadTs: "1700000000.000100", state: "new", note: null, teammate: false };

const call = (text: string, ts = "1700000000.000100"): SlackCall => ({ repository: TIMBER, bot: BOT, mode: "issue", caller: "U0MOCK0002", channel: "C0SECURITY", ts, threadTs: ts, text, permalink: PERMALINK, teammate: false });

describe("the pure parts", () => {
	test("the title is the first line that is not blank, and the body is the message and its link", () => {
		expect(slackIssueRequest("\n  \n  The login page is broken  \nIt shows a 500 after sign in.\n", PERMALINK, null)).toEqual({
			tracker: null, title: "The login page is broken", body: `The login page is broken  \nIt shows a 500 after sign in.\n\nFrom Slack: ${PERMALINK}`,
		});
		expect(slackIssueRequest("Broken", null, "jira")).toEqual({ tracker: "jira", title: "Broken", body: "Broken" });
	});

	test("an all-blank message makes no issue", () => {
		expect(slackIssueRequest("", PERMALINK, null)).toBeNull();
		expect(slackIssueRequest(" \n\t\n ", PERMALINK, null)).toBeNull();
	});

	test("each reply is word for word", () => {
		expect(slackReplies.blank("slack-fixer")).toBe("Say what you need after @slack-fixer.");
		expect(slackReplies.made("101", ITEM.url)).toBe(`Made 101: ${ITEM.url}`);
		expect(slackReplies.queued(2)).toBe("Queued behind 2.");
		expect(slackReplies.staged("101")).toBe("Worktree ready for 101; it waits for someone to start the agent.");
		expect(slackReplies.started("101")).toBe("Agent started on 101.");
		expect(slackReplies.pullRequest("https://github.com/example/timber/pull/4")).toBe("Pull request: https://github.com/example/timber/pull/4");
		expect(slackReplies.done("101")).toBe("Done: 101 merged and checked.");
		expect(slackReplies.needsPerson("the merge does not hold.")).toBe("Needs a person: the merge does not hold.");
		expect(slackReplies.failed("Could not claim 101.")).toBe("Failed: Could not claim 101.");
	});

	test("each step is said once, only further along; a needs-person reason once each; the level's last step lets the item go", () => {
		const started = slackStepped({ ...ITEM, state: "taking" }, { kind: "started" }, "pr");
		expect(started.line).toBe("Agent started on 101.");
		expect(started.item?.state).toBe("started");
		expect(slackStepped(started.item!, { kind: "started" }, "pr")).toEqual({ line: null, item: started.item });
		const needs = slackStepped(started.item!, { kind: "needs-person", reason: "no commits." }, "pr");
		expect(needs.line).toBe("Needs a person: no commits.");
		expect(needs.item).toMatchObject({ state: "started", note: "no commits." });
		expect(slackStepped(needs.item!, { kind: "needs-person", reason: "no commits." }, "pr").line).toBeNull();
		const pr = slackStepped(needs.item!, { kind: "pr", url: "https://github.com/example/timber/pull/4" }, "pr");
		expect(pr.line).toBe("Pull request: https://github.com/example/timber/pull/4");
		expect(slackStepped(pr.item!, { kind: "done" }, "pr")).toEqual({ line: "Done: 101 merged and checked.", item: null });
		expect(slackStepped({ ...ITEM, state: "taking" }, { kind: "staged" }, "stage")).toEqual({ line: slackReplies.staged("101"), item: null });
		expect(slackStepped({ ...ITEM, state: "taking" }, { kind: "started" }, "start").item).toBeNull();
		// A level not known lets nothing go.
		expect(slackStepped({ ...ITEM, state: "taking" }, { kind: "started" }, null).item?.state).toBe("started");
	});

	test("an item that needs a person while being taken was taken: it waits as staged, and starting it is still said", () => {
		const refused = slackStepped({ ...ITEM, state: "taking" }, { kind: "needs-person", reason: "no agent." }, "start");
		expect(refused).toEqual({ line: "Needs a person: no agent.", item: { ...ITEM, state: "staged", note: "no agent." } });
		// The same reason again says nothing, and the item is still not left being taken.
		expect(slackStepped({ ...ITEM, state: "taking", note: "no agent." }, { kind: "needs-person", reason: "no agent." }, "start"))
			.toEqual({ line: null, item: { ...ITEM, state: "staged", note: "no agent." } });
		expect(slackStepped(refused.item!, { kind: "started" }, "start")).toEqual({ line: "Agent started on 101.", item: null });
		expect(slackStepped(refused.item!, { kind: "started" }, "pr").item?.state).toBe("started");
	});

	test("an item saved without `teammate`, or with one that is not a boolean, is read as a teammate's", () => {
		const { teammate: _none, ...old } = ITEM;
		const read = readSlackItems({ [TIMBER]: [old, { ...ITEM, key: "102", teammate: "no" }, { ...ITEM, key: "103" }] });
		expect(read[TIMBER]!.map(item => item.teammate)).toEqual([true, true, false]);
	});

	test("a failure is said once, until Retry puts the item back", () => {
		const failed = slackStepped({ ...ITEM, state: "taking" }, { kind: "failed", reason: "Could not claim 101." }, "start");
		expect(failed).toEqual({ line: "Failed: Could not claim 101.", item: { ...ITEM, state: "failed", note: null } });
		expect(slackStepped(failed.item!, { kind: "failed", reason: "Could not claim 101." }, "start").line).toBeNull();
		// A step after a failure, such as a retried take that worked, is said.
		expect(slackStepped(failed.item!, { kind: "started" }, "pr").line).toBe("Agent started on 101.");
	});

	test("items are kept by repository, once per bot and issue, and read back from the settings file", () => {
		let saved = withSlackItem({}, TIMBER, ITEM);
		saved = withSlackItem(saved, TIMBER, { ...ITEM, key: "102" });
		saved = withSlackItem(saved, TIMBER, { ...ITEM, state: "queued" });
		expect(saved[TIMBER]!.map(item => `${item.key} ${item.state}`)).toEqual(["101 queued", "102 new"]);
		const settings = parseSettings(serializeSettings({ repositories: [], slackItems: saved }))!;
		expect(settings.slackItems).toEqual(saved);
		expect(readSlackItems({ [TIMBER]: [{ ...ITEM, state: "lost" }, { ...ITEM, key: "" }, ITEM] })).toEqual({ [TIMBER]: [ITEM] });
		expect(withoutSlackItem(withoutSlackItem(saved, TIMBER, BOT, "101"), TIMBER, BOT, "102")).toEqual({});
	});
});

describe("the items the main process keeps", () => {
	let folder: string;
	beforeEach(async () => {
		folder = await mkdtemp(join(tmpdir(), "timber-slack-items-"));
	});
	afterEach(async () => {
		await rm(folder, { recursive: true, force: true });
	});

	test("a teammate's issue is known as one even when it could not be saved, and after a restart when it was", async () => {
		const folder = await mkdtemp(join(tmpdir(), "slack-teammate-"));
		const holder = createSettingsHolder(join(folder, "settings.json"), () => {});
		const unsaved = createSavedSlackItems({ ...holder, save: async () => {
			throw new Error("disk full");
		} });
		unsaved.relayed({ repository: TIMBER, bot: BOT, channel: ITEM.channel, threadTs: ITEM.threadTs });
		expect(await unsaved.put(TIMBER, { ...ITEM, teammate: true })).toMatchObject({ ok: false });
		expect(await unsaved.teammate(TIMBER, BOT, "101")).toBe(true);
		expect(await unsaved.teammate(TIMBER, BOT, "102")).toBe(false);

		const first = createSavedSlackItems(holder);
		first.relayed({ repository: TIMBER, bot: BOT, channel: ITEM.channel, threadTs: ITEM.threadTs });
		await first.put(TIMBER, { ...ITEM, teammate: true });
		await first.put(TIMBER, { ...ITEM, key: "102" });
		const second = createSavedSlackItems(createSettingsHolder(join(folder, "settings.json"), () => {}));
		expect(await second.teammate(TIMBER, BOT, "101")).toBe(true);
		expect(await second.teammate(TIMBER, BOT, "102")).toBe(false);
		await rm(folder, { recursive: true, force: true });
	});

	test("an item is kept only for a thread a call was handed on for, and its thread stays known across a restart", async () => {
		const file = join(folder, "settings.json");
		const first = createSavedSlackItems(createSettingsHolder(file, () => {}));
		const thread = { channel: ITEM.channel, threadTs: ITEM.threadTs };
		expect(await first.put(TIMBER, ITEM)).toEqual({ ok: false, message: `${BOT} was not called in that Slack thread. Nothing was saved.` });
		expect(await first.knows(TIMBER, BOT, thread)).toBe(false);
		first.relayed({ repository: TIMBER, bot: BOT, channel: ITEM.channel, threadTs: ITEM.threadTs });
		expect(await first.put(TIMBER, ITEM)).toEqual({ ok: true });
		expect(await first.put(TIMBER, { ...ITEM, state: "nope" })).toMatchObject({ ok: false });
		const second = createSavedSlackItems(createSettingsHolder(file, () => {}));
		expect(await second.load(TIMBER)).toEqual([ITEM]);
		expect(await second.knows(TIMBER, BOT, thread)).toBe(true);
		// Another bot was not called there.
		expect(await second.knows(TIMBER, "bug-fixer", thread)).toBe(false);
		expect(await second.put(TIMBER, { ...ITEM, state: "queued" })).toEqual({ ok: true });
		expect(await second.remove(TIMBER, BOT, "101")).toEqual({ ok: true });
		expect(await second.load(TIMBER)).toEqual([]);
		expect(await second.knows(TIMBER, BOT, thread)).toBe(false);
	});
});

describe("the window's items with stand-in dependencies", () => {
	/** Items over a pretend engine that keeps them and every line posted. */
	function items(start: SlackItem[], ran: { links?: string[]; skipped?: string[] } = {}) {
		let kept = start.map(item => ({ ...item }));
		const posted: string[] = [];
		const drained: string[] = [];
		const slack = createSlackItems({
			engine: {
				createIssue: async () => ({ outcome: "unsupported" }),
				slackReply: async (_repository, _bot, _thread, text) => {
					posted.push(text);
					return { outcome: "posted", ts: "1.0" };
				},
				slackItems: async () => kept.map(item => ({ ...item })),
				putSlackItem: async (_repository, item) => {
					kept = [...kept.filter(other => other.key !== item.key), { ...item }];
					return { ok: true };
				},
				removeSlackItem: async (_repository, _bot, key) => {
					kept = kept.filter(other => other.key !== key);
					return { ok: true };
				},
			},
			bot: () => ({ level: "start", tracker: null } as BotSettings),
			links: () => (ran.links ?? []).map(key => ({ worktree: `/w/${key}`, branch: key, bot: BOT, key, title: "", url: "", started: false })),
			skipped: () => ran.skipped ?? [],
			log: () => {},
			drain: (_repository, bot) => void drained.push(bot),
		});
		return { slack, posted, drained, kept: () => kept };
	}

	test("an item left taking whose take ran says so once, is not taken again, and Retry puts it back", async () => {
		const run = items([{ ...ITEM, state: "taking" }], { links: ["101"] });
		expect(await run.slack.waiting(TIMBER, BOT)).toEqual([]);
		expect(await run.slack.waiting(TIMBER, BOT)).toEqual([]);
		expect(run.posted).toEqual(["Needs a person: The app stopped while it was taking 101. Look at its worktree, or Retry it in the Bots view."]);
		expect(run.kept()).toMatchObject([{ key: "101", state: "failed" }]);
		run.slack.retry(TIMBER, BOT, "101");
		await Bun.sleep(1);
		expect(run.kept()).toMatchObject([{ key: "101", state: "new", note: null }]);
		expect(run.drained).toEqual([BOT]);
	});

	test("an item left taking whose take never ran is taken again; a dismissed failed item is let go", async () => {
		const run = items([{ ...ITEM, state: "taking" }, { ...ITEM, key: "102", state: "failed" }]);
		expect(await run.slack.waiting(TIMBER, BOT)).toEqual([{ key: "101", title: ITEM.title, url: ITEM.url, state: "taking" }]);
		run.slack.dismiss(TIMBER, BOT, "102");
		await Bun.sleep(1);
		expect(run.kept().map(item => item.key)).toEqual(["101"]);
		expect(run.posted).toEqual([]);
	});

	test("a call to a bot that only notifies, or a Timber that cannot make issues, says why and keeps nothing", async () => {
		const run = items([]);
		await run.slack.called({ ...call("Broken"), bot: BOT });
		expect(run.posted).toEqual(["Failed: the Timber found cannot make issues. Update Timber."]);
		const notify = createSlackItems({
			engine: { createIssue: async () => { throw new Error("not asked"); }, slackReply: async (_r, _b, _t, text) => (run.posted.push(text), { outcome: "posted", ts: "1" }), slackItems: async () => [], putSlackItem: async () => ({ ok: true }), removeSlackItem: async () => ({ ok: true }) },
			bot: () => ({ level: "notify", tracker: null } as BotSettings),
			links: () => [], skipped: () => [], log: () => {}, drain: () => {},
		});
		await notify.called(call("Broken"));
		expect(run.posted[1]).toBe(`Failed: ${BOT} only notifies, so it makes no issue.`);
		expect(run.kept()).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// Through the store, over the mock engine

let pumped: ReturnType<typeof manualClock> | null = null;
const until = async (holds: () => boolean, what: string) => {
	for (let round = 0; round < 400; round += 1) {
		if (holds()) return;
		pumped?.advance(0);
		await Bun.sleep(1);
	}
	throw new Error(`Never: ${what}`);
};

async function startedStore(engine: ReturnType<typeof createMockEngine>) {
	const clock = manualClock();
	pumped = clock;
	const store = createAppStore(engine, clock.schedule);
	const stop = store.start();
	await until(() => store.getState().repositories.length > 0 && store.getState().timber?.known === true, "the repositories and Timber are read");
	return { store, clock, stop };
}

/** Change the issue bot's settings, then approve it and turn it on, as the person would. */
async function turnOn(engine: ReturnType<typeof createMockEngine>, settings: Partial<BotSettings> = {}) {
	const sample = sampleBots(TIMBER);
	const bots = (sample.state === "listed" ? sample.bots : []).map(bot => bot.name === BOT && bot.settings !== null ? { ...bot, settings: { ...bot.settings, ...settings } } : bot);
	engine.setBots(TIMBER, { state: "listed", slack: true, bots });
	const listed = await engine.listBots(TIMBER);
	const bot = (listed.state === "listed" ? listed.bots : []).find(each => each.name === BOT)!;
	await engine.approveBot(TIMBER, BOT, bot.digest, bot.workflowDigest);
	await engine.setBotEnabled(TIMBER, BOT, true);
}

const repliesIn = (engine: ReturnType<typeof createMockEngine>, threadTs = "1700000000.000100") => engine.slackReplies().filter(reply => reply.threadTs === threadTs).map(reply => reply.text);
const takes = (engine: ReturnType<typeof createMockEngine>) => engine.botCalls().filter(each => each.method === "takeBot");
const issueUrl = (key: string) => `https://github.com/example/timber/issues/${key}`;

/** A store whose issue bot runs, with its first check done. */
async function running(settings: Partial<BotSettings> = {}, engine = createMockEngine()) {
	await turnOn(engine, settings);
	const started = await startedStore(engine);
	started.clock.advance(0);
	await until(() => engine.botCalls().some(each => each.method === "checkBot" && each.args[0] === BOT), "the bot checked");
	return { engine, ...started };
}

describe("issue mode in the store, over the mock engine", () => {
	test("a call makes the issue with the message and its link, replies with the key, and takes it with --slack", async () => {
		const { engine, stop } = await running();
		engine.callSlackBot(call("The login page is broken\nIt shows a 500."));
		await until(() => repliesIn(engine).length === 2, "two replies");
		const create = engine.botCalls().find(each => each.method === "createIssue")!;
		expect(create.args).toEqual([{ tracker: null, title: "The login page is broken", body: `The login page is broken\nIt shows a 500.\n\nFrom Slack: ${PERMALINK}` }]);
		expect(takes(engine).map(each => each.args)).toEqual([[BOT, "101", { slack: true, issue: { title: "The login page is broken", url: issueUrl("101") } }]]);
		expect(repliesIn(engine)).toEqual([`Made 101: ${issueUrl("101")}`, "Agent started on 101."]);
		// A start bot's item is let go once its agent started: nothing more to say.
		expect(await engine.slackItems(TIMBER)).toEqual([]);
		stop();
	});

	test("an all-blank message makes no issue, and is asked what it needs", async () => {
		const { engine, stop } = await running();
		engine.callSlackBot(call("   \n "));
		await until(() => repliesIn(engine).length === 1, "a reply");
		expect(repliesIn(engine)).toEqual([`Say what you need after @${BOT}.`]);
		expect(engine.botCalls().some(each => each.method === "createIssue")).toBe(false);
		stop();
	});

	test("a teammate's call makes the issue and the worktree but starts no agent; the owner's Start agent does, and the thread hears both", async () => {
		const { engine, store, clock, stop } = await running();
		engine.callSlackBot({ ...call("The login page is broken"), teammate: true });
		await until(() => repliesIn(engine).length === 2, "two replies");
		const why = `No agent started for 101: ${TEAMMATE_ASKED}`;
		expect(repliesIn(engine)).toEqual([`Made 101: ${issueUrl("101")}`, `Needs a person: ${why}`]);
		expect(await engine.slackItems(TIMBER)).toMatchObject([{ key: "101", state: "staged", teammate: true }]);
		const [item] = store.getState().bots[TIMBER]!.needsYou;
		expect(item).toMatchObject({ kind: "staged", key: "101", detail: TEAMMATE_ASKED });
		// The next check takes it no more, and says nothing more.
		const checks = () => engine.botCalls().filter(each => each.method === "checkBot" && each.args[0] === BOT).length;
		const before = checks();
		clock.advance(300_000);
		await until(() => checks() > before, "the next check");
		expect(takes(engine)).toHaveLength(1);
		expect(repliesIn(engine)).toHaveLength(2);
		await store.startBotItem(TIMBER, item!, { cols: 80, rows: 24 });
		await until(() => repliesIn(engine).length === 3, "a third reply");
		expect(repliesIn(engine)[2]).toBe("Agent started on 101.");
		expect(await engine.slackItems(TIMBER)).toEqual([]);
		stop();
	});

	test("a stage bot says its worktree is ready, once", async () => {
		const { engine, stop } = await running({ level: "stage" });
		engine.callSlackBot(call("Broken"));
		await until(() => repliesIn(engine).length === 2, "two replies");
		expect(repliesIn(engine)).toEqual([`Made 101: ${issueUrl("101")}`, "Worktree ready for 101; it waits for someone to start the agent."]);
		stop();
	});

	test("with the cap full the issue is queued once, survives a restart, and is taken when a slot frees, replying in its own thread", async () => {
		const engine = createMockEngine();
		const first = await running({ cap: 1 }, engine);
		engine.callSlackBot(call("First", "1.1"));
		await until(() => repliesIn(engine, "1.1").length === 2, "the first was taken");
		engine.callSlackBot(call("Second", "2.2"));
		await until(() => repliesIn(engine, "2.2").length === 2, "the second was queued");
		expect(repliesIn(engine, "2.2")).toEqual([`Made 102: ${issueUrl("102")}`, "Queued behind 1."]);
		// A check later, still full: nothing more is said.
		first.clock.advance(300_000);
		await until(() => engine.botCalls().filter(each => each.method === "checkBot" && each.args[0] === BOT).length === 2, "a second check");
		await Bun.sleep(5);
		expect(repliesIn(engine, "2.2")).toHaveLength(2);
		expect(await engine.slackItems(TIMBER)).toMatchObject([{ key: "102", state: "queued", channel: "C0SECURITY", threadTs: "2.2" }]);
		first.stop();

		// A restart: the queue comes back, and once the first agent ended the second is taken.
		const second = await startedStore(engine);
		second.clock.advance(0);
		await until(() => engine.botCalls().filter(each => each.method === "checkBot" && each.args[0] === BOT).length === 3, "the restarted store checked");
		expect(takes(engine)).toHaveLength(1);
		const firstWorktree = engine.botWorktrees().worktrees[TIMBER]!.find(link => link.key === "101")!.worktree;
		const id = second.store.getState().repositories[0]!.worktrees.find(worktree => worktree.path === firstWorktree)!.id;
		const session = second.store.getState().terminals.find(each => each.worktree === id)!;
		engine.endTerminal(session.id, 0);
		await until(() => repliesIn(engine, "2.2").length === 3, "the second was taken");
		expect(repliesIn(engine, "2.2")[2]).toBe("Agent started on 102.");
		expect(takes(engine).map(each => each.args[1])).toEqual(["101", "102"]);
		second.stop();
	});

	test("a failed take says Timber's reason and is skip-listed; Retry takes it again and says how it went", async () => {
		const { engine, store, stop } = await running();
		engine.endBotTakes("failed");
		engine.callSlackBot(call("Broken"));
		await until(() => repliesIn(engine).length === 2, "two replies");
		const [, failed] = repliesIn(engine);
		expect(failed).toStartWith("Failed: ");
		const item = store.getState().bots[TIMBER]!.needsYou.find(each => each.kind === "take-failed")!;
		expect(failed).toBe(`Failed: ${item.detail}`);
		expect(engine.botWorktrees().skips[TIMBER]).toEqual([{ bot: BOT, key: "101" }]);
		expect(await engine.slackItems(TIMBER)).toMatchObject([{ key: "101", state: "failed" }]);
		engine.endBotTakes("taken");
		store.retryBotKey(TIMBER, BOT, "101");
		await until(() => repliesIn(engine).length === 3, "a third reply");
		expect(repliesIn(engine)[2]).toBe("Agent started on 101.");
		stop();
	});

	test("an issue Timber cannot make says why, and nothing is queued", async () => {
		const { engine, stop } = await running();
		engine.setIssueCreates({ outcome: "failed", reason: "forbidden", message: "GitHub refused the token." });
		engine.callSlackBot(call("Broken"));
		await until(() => repliesIn(engine).length === 1, "a reply");
		expect(repliesIn(engine)).toEqual(["Failed: GitHub refused the token."]);
		expect(await engine.slackItems(TIMBER)).toEqual([]);
		stop();
	});
});
