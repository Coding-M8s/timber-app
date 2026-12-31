import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSettingsHolder } from "../src/bun/settings";
import { SlackError } from "../src/bun/slack-api";
import type { SlackBotTokens } from "../src/bun/slack-tokens";
import { createSavedWatchRecords } from "../src/bun/watch-records";
import { WATCH_RELIST_MS, WATCH_RETRY_MS, type WatchRunner, createWatchRunner } from "../src/bun/watch-runner";
import type { AgentSetting } from "../src/shared/agent";
import { type BotApprovals, type BotList, type ListedBot, botApproval, savedBot, withBotApproval, withBotEnabled } from "../src/shared/bots";
import { programByName } from "../src/shared/dispatch-offer";
import type { BotWatch, WatchJob } from "../src/shared/watch";
import { windows } from "./support/runtime";

// Built so this file never holds a token kind literally, as src/shared/slack.ts does.
const BOT_TOKEN = `${["xo", "xb-"].join("")}1-2-secretbot`;
const APP = "A0123456789";
/** The digest of the watch files, as Timber lists it. */
const SCRIPTS = "e".repeat(64);
const OWNER = "U0123456789";
const CHANNEL = "C0123456789";
const OTHER_CHANNEL = "C0999999999";
const MINUTE = 60_000;

/** The job's command: notes what it was given, then prints what the test wrote beside it. */
const COMMAND = `
const fs = require("node:fs");
const input = fs.readFileSync(0, "utf8");
fs.appendFileSync("runs", JSON.stringify({ input, env: process.env, cwd: process.cwd() }) + "\\n");
const behavior = fs.readFileSync("output", "utf8");
if (behavior === "sleep") Bun.sleepSync(60_000);
if (behavior === "hold") {
	while (!fs.existsSync("go")) Bun.sleepSync(10);
	process.stdout.write(JSON.stringify({ schemaVersion: 1, findings: [] }));
	process.exit(0);
}
if (behavior === "fail") { console.error("secret-on-stderr"); process.exit(3); }
process.stdout.write(behavior);
`;

const AGENT = `#!${process.execPath}
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
const here = import.meta.dir;
const input = await Bun.stdin.text();
appendFileSync(join(here, "agent-runs"), JSON.stringify({ input, env: process.env }) + "\\n");
process.stdout.write(readFileSync(join(here, "answer"), "utf8"));
`;

const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const everyMinute = { cron: "* * * * *", minutes: numbers(0, 59), hours: numbers(0, 23), days: numbers(1, 31), months: numbers(1, 12), weekdays: numbers(0, 6) };
const job = (change: Partial<WatchJob> = {}): WatchJob => ({ ...everyMinute, run: [process.execPath, "command.js"], agent: false, post: ["channel"], ...change });
const finding = (id: string, change: { revision?: string; text?: string; to?: string[] } = {}) => ({ id, revision: "1", text: `About ${id}`, ...change });
const output = (findings: unknown[], rest: object = {}) => JSON.stringify({ schemaVersion: 1, findings, ...rest });

describe.skipIf(windows)("the watch runner", () => {
	let root: string;
	let bin: string;
	let repository: string;
	let other: string;
	let settingsFile: string;
	let runners: WatchRunner[] = [];

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-watch-")));
		bin = join(root, "bin");
		repository = join(root, "repository");
		other = join(root, "other");
		settingsFile = join(root, "settings.json");
		for (const folder of [bin, repository, other]) mkdirSync(folder);
		for (const folder of [repository, other]) writeFileSync(join(folder, "command.js"), COMMAND);
		writeFileSync(join(bin, "claude"), AGENT);
		chmodSync(join(bin, "claude"), 0o755);
		prints(output([finding("one")]));
	});
	afterEach(() => {
		for (const runner of runners) runner.stopAll();
		runners = [];
		rmSync(root, { recursive: true, force: true });
	});

	const prints = (text: string, folder = repository) => writeFileSync(join(folder, "output"), text);
	const lines = <Line>(path: string): Line[] => {
		try {
			return readFileSync(path, "utf8").trim().split("\n").map(line => JSON.parse(line) as Line);
		} catch {
			return [];
		}
	};
	const runs = (folder = repository) => lines<{ input: string; env: Record<string, string>; cwd: string }>(join(folder, "runs"));
	const agentRuns = () => lines<{ input: string; env: Record<string, string> }>(join(bin, "agent-runs"));

	async function until(met: () => boolean | Promise<boolean>): Promise<void> {
		for (let attempt = 0; attempt < 2000; attempt += 1) {
			if (await met()) return;
			await Bun.sleep(5);
		}
		throw new Error("What was waited for never happened.");
	}

	interface World {
		watch: BotWatch;
		channels: string[];
		on: boolean;
		/** The file's digest as listed: change it and the approval no longer holds. */
		digest: string;
		listed: boolean;
		/** Checkouts whose list no longer has the bot. */
		gone: Set<string>;
		/** The bot's name, as its file is named. */
		name: string;
		listFails: boolean;
		connected: boolean;
		/** Channels Slack refuses a post to. */
		refused: Set<string>;
		saveFails: boolean;
		/** The provider rules know no terms for the agent, so the app may not start it by itself. */
		unknownAgent: boolean;
		approvals: BotApprovals;
		time: number;
		posted: { channel: string; text: string }[];
		log: string[];
		outdated: string[];
		lists: number;
	}

	function world(jobs: Record<string, WatchJob> = { daily: job() }, change: Partial<World> = {}): World {
		return {
			watch: { timezone: "UTC", files: ["command.js"], jobs }, channels: [CHANNEL], on: true, digest: "a".repeat(64), listed: true, gone: new Set(), name: "watcher", listFails: false, connected: true,
			refused: new Set(), saveFails: false, unknownAgent: false, approvals: {}, time: Date.UTC(2026, 0, 5, 12, 0, 30), posted: [], log: [], outdated: [], lists: 0, ...change,
		};
	}

	function start(state: World, change: { timeoutMilliseconds?: number } = {}) {
		for (const path of [repository, other]) state.approvals = withBotEnabled(withBotApproval(state.approvals, path, "watcher", { digest: "a".repeat(64), workflowDigest: SCRIPTS }), path, "watcher", true);
		const settings = createSettingsHolder(settingsFile, () => {});
		let wake = () => {};
		let runner: WatchRunner;
		const botOf = (path: string): ListedBot => ({
			name: state.name, path: `${path}/.timber/bots/${state.name}.md`, digest: state.digest, workflowDigest: SCRIPTS, error: null,
			on: state.on && savedBot(state.approvals, path, state.name)?.on === true,
			approval: botApproval(state.approvals, path, state.name, state.digest, SCRIPTS),
			settings: {
				name: state.name, level: null, trigger: null, claim: { kind: "none" }, agent: null, workflow: null, cap: 2, everyMs: 300_000, draft: true, tracker: null,
				events: { claimed: { status: null, fields: {}, comment: null }, pr: { status: null, fields: {}, comment: null }, done: { status: null, fields: {}, comment: null } },
				slack: { mode: "watch", app: APP, owner: OWNER, channels: state.channels, direct: false, callers: [] },
				watch: state.watch, instructions: "Keep what matters.",
			},
		});
		const listBots = async (path: string): Promise<BotList> => {
			state.lists += 1;
			const list: BotList = state.listFails ? { state: "failed", message: "Timber did not answer." } : { state: "listed", bots: state.listed && !state.gone.has(path) ? [botOf(path)] : [], slack: true };
			// As the app's list does: each one is told to the runner.
			runner.sync(path, list);
			return list;
		};
		const claude: AgentSetting = { name: "Claude Code", command: "claude" };
		runner = createWatchRunner({
			...change,
			listBots,
			isListed: async () => true,
			approvals: async () => state.approvals,
			tokens: { bot: () => state.connected ? { app: APP, team: "T1", user: OWNER, owner: OWNER, botToken: BOT_TOKEN, appToken: null } satisfies SlackBotTokens : null },
			api: {
				post: async (_, message) => {
					if (state.refused.has(message.channel)) throw new SlackError("chat.postMessage", "not_in_channel");
					state.posted.push({ channel: message.channel, text: message.text });
					return { ts: "1.0" };
				},
			},
			records: createSavedWatchRecords({ ...settings, save: async next => {
				if (state.saveFails) throw new Error("The disk is full.");
				await settings.save(next);
			} }, message => void state.log.push(message)),
			agents: async () => [claude],
			locate: () => ({ state: "found", path: join(bin, "claude") }),
			repositoryAgent: async () => null,
			programOf: state.unknownAgent ? () => null : programByName,
			agentRules: async () => ({ agentFollowUpsOff: [], agentSignInKinds: {} }),
			changed: () => {},
			outdated: path => void state.outdated.push(path),
			environment: { PATH: process.env.PATH, HOME: process.env.HOME, TIMBER_KEEP: "kept", SLACK_BOT_TOKEN: BOT_TOKEN, PASTED: BOT_TOKEN },
			now: () => state.time,
			schedule: task => {
				wake = task;
				return () => {};
			},
			log: line => void state.log.push(line),
		});
		runners.push(runner);

		const stateOf = async (path = repository) => (await runner.jobs(path)).watcher?.daily;
		/** The bots were listed, as at the app's start, and the runner knows each job's next time. */
		const listed = async (path = repository) => {
			await listBots(path);
			await until(async () => (await stateOf(path))?.nextRunAt != null);
		};
		/** Move the time on and look at the schedule, as the runner's timer would. */
		const advance = (milliseconds: number) => {
			state.time += milliseconds;
			wake();
		};
		/** How many runs ended or were refused. */
		const ended = () => state.log.filter(line => / (ran|did not run) /u.test(line)).length;
		/** Move on a minute and wait for the run that brings. */
		const nextRun = async () => {
			const before = ended();
			advance(MINUTE);
			await until(async () => ended() > before && (await stateOf())?.running !== true);
		};
		return { runner, listBots, listed, advance, nextRun, ended, stateOf };
	}

	test("a due job posts each finding once per destination, again when its revision changes, and not after a restart", async () => {
		const state = world({ daily: job({ post: ["channel", "owner"] }) });
		const first = start(state);
		await first.listed();
		expect(runs()).toEqual([]);
		await first.nextRun();
		expect(state.posted).toEqual([{ channel: CHANNEL, text: "About one" }, { channel: OWNER, text: "About one" }]);
		expect(runs()[0]!.cwd).toBe(repository);
		expect(JSON.parse(runs()[0]!.input)).toEqual({ schemaVersion: 1, lastSuccessAt: null, reported: [] });

		await first.nextRun();
		expect(state.posted).toHaveLength(2);
		expect(JSON.parse(runs()[1]!.input)).toEqual({ schemaVersion: 1, lastSuccessAt: "2026-01-05T12:01:30.000Z", reported: [{ id: "one", revision: "1" }] });
		first.runner.stopAll();

		const again = start(state);
		await again.listed();
		await again.nextRun();
		expect(state.posted).toHaveLength(2);
		prints(output([finding("one", { revision: "2", text: "One is fixed" })]));
		await again.nextRun();
		expect(state.posted.slice(2)).toEqual([{ channel: CHANNEL, text: "One is fixed" }, { channel: OWNER, text: "One is fixed" }]);
	});

	test("a post Slack refused is tried again, at that destination alone", async () => {
		const state = world({ daily: job({ post: ["channel", "owner"] }) }, { channels: [CHANNEL, OTHER_CHANNEL], refused: new Set([OTHER_CHANNEL]) });
		const app = start(state);
		await app.listed();
		await app.nextRun();
		expect(state.posted.map(each => each.channel)).toEqual([CHANNEL, OWNER]);
		const failed = await app.stateOf();
		expect(failed?.failure).toContain(`Could not post to ${OTHER_CHANNEL}`);
		expect(failed?.failure).toContain("Invite the bot to the channel.");

		state.refused.clear();
		await app.nextRun();
		expect(state.posted.map(each => each.channel)).toEqual([CHANNEL, OWNER, OTHER_CHANNEL]);
		expect((await app.stateOf())?.failure).toBeNull();
		// A run that did not work is no last success.
		expect(JSON.parse(runs()[1]!.input).lastSuccessAt).toBeNull();
	});

	test("a settings file that cannot be saved posts nothing twice", async () => {
		const state = world(undefined, { saveFails: true });
		const app = start(state);
		await app.listed();
		await app.nextRun();
		await app.nextRun();
		expect(state.posted).toHaveLength(1);
	});

	test("a finding's to narrows the job's post and never adds to it", async () => {
		const state = world({ daily: job({ post: ["channel"] }) });
		prints(output([finding("private", { to: ["owner"] }), finding("public")]));
		const app = start(state);
		await app.listed();
		await app.nextRun();
		expect(state.posted).toEqual([{ channel: CHANNEL, text: "About public" }]);

		state.watch = { ...state.watch, jobs: { daily: job({ post: ["channel", "owner"] }) } };
		state.digest = "b".repeat(64);
		state.approvals = withBotApproval(state.approvals, repository, "watcher", { digest: state.digest, workflowDigest: SCRIPTS });
		await app.listed();
		await app.nextRun();
		expect(state.posted.slice(1)).toEqual([{ channel: OWNER, text: "About private\n\nAbout public" }]);
	});

	test.each([
		["off", { on: false }],
		["changed since it was approved", { digest: "c".repeat(64) }],
		["not connected here", { connected: false }],
	] as [string, Partial<World>][])("nothing runs for a bot that is %s", async (_, change) => {
		const state = world(undefined, change);
		const app = start(state);
		await app.listBots(repository);
		expect(await app.runner.runNow(repository, "watcher", "daily")).toMatchObject({ ok: false, message: expect.stringContaining("Nothing was run.") });
		app.advance(10 * MINUTE);
		await Bun.sleep(50);
		expect(runs()).toEqual([]);
		expect(state.posted).toEqual([]);
	});

	test("a file changed after the last list runs nothing, and says to read the bots again", async () => {
		const state = world();
		const app = start(state);
		await app.listed();
		state.digest = "c".repeat(64);
		await app.nextRun();
		expect(runs()).toEqual([]);
		expect(state.outdated).toEqual([repository]);
	});

	test("several missed times are caught up by one run", async () => {
		const state = world();
		const app = start(state);
		await app.listed();
		app.advance(3 * 60 * MINUTE);
		await until(() => app.ended() === 1);
		app.advance(1000);
		await Bun.sleep(50);
		expect(runs()).toHaveLength(1);
	});

	test("a bot that was not listed at its time catches up once when it is back, and reposts nothing", async () => {
		const state = world();
		const app = start(state);
		await app.listed();
		await app.nextRun();
		state.listed = false;
		await app.nextRun();
		await app.nextRun();
		expect(runs()).toHaveLength(1);
		state.listed = true;
		await app.listed();
		await app.nextRun();
		expect(runs()).toHaveLength(2);
		expect(state.posted).toHaveLength(1);
	});

	test("a list that fails is tried again after a minute, not at once", async () => {
		const state = world();
		const app = start(state);
		await app.listed();
		state.listFails = true;
		await app.nextRun();
		const lists = state.lists;
		app.advance(1000);
		await Bun.sleep(50);
		expect(state.lists).toBe(lists);
		state.listFails = false;
		const before = app.ended();
		app.advance(WATCH_RETRY_MS);
		await until(() => app.ended() > before);
		expect(runs()).toHaveLength(1);
	});

	test("Run now runs the job at once, and refuses a job the bot does not have", async () => {
		const state = world();
		const app = start(state);
		await app.listed();
		expect(await app.runner.runNow(repository, "watcher", "nightly")).toEqual({ ok: false, message: "watcher has no job named nightly. Nothing was run." });
		expect(await app.runner.runNow(repository, "watcher", "daily")).toEqual({ ok: true });
		await until(() => app.ended() === 1);
		expect(state.posted).toHaveLength(1);
	});

	test("turning the bot off stops its command and posts nothing", async () => {
		prints("sleep");
		const state = world();
		const app = start(state);
		await app.listed();
		app.advance(MINUTE);
		await until(() => runs().length === 1);
		app.runner.drop(repository, "watcher");
		await until(async () => (await app.stateOf())?.running !== true);
		expect(state.posted).toEqual([]);
		expect((await app.stateOf())?.lastRunAt).toBeNull();
	});

	test("a command that failed posts nothing, and its job says so in the app's words", async () => {
		prints("fail");
		const state = world();
		const app = start(state);
		await app.listed();
		await app.nextRun();
		expect(state.posted).toEqual([]);
		expect((await app.stateOf())?.failure).toBe("The command exited with code 3.");
		expect(state.log.join("\n")).not.toContain("secret-on-stderr");
	});

	test("neither the command nor the agent gets a Slack token, and the logs hold no finding", async () => {
		prints(output([finding("one", { text: "very private words" })], { failedSources: ["NVD"] }));
		writeFileSync(join(bin, "answer"), "[\"one\"]");
		const state = world({ daily: job({ agent: true }) });
		const app = start(state);
		await app.listed();
		await app.nextRun();
		for (const env of [runs()[0]!.env, agentRuns()[0]!.env]) {
			expect(env.TIMBER_KEEP).toBe("kept");
			expect(Object.values(env).join("\n")).not.toContain(BOT_TOKEN);
		}
		expect(state.posted).toEqual([{ channel: CHANNEL, text: "very private words" }]);
		expect((await app.stateOf())?.failedSources).toEqual(["NVD"]);
		expect(state.log.join("\n")).not.toContain("very private words");
		expect(readFileSync(settingsFile, "utf8")).not.toContain("very private words");
	});

	test("the agent picks which findings to post, and is not asked again about one it left out", async () => {
		prints(output([finding("one"), finding("two")]));
		writeFileSync(join(bin, "answer"), "```json\n[\"two\", \"invented\"]\n```\n");
		const state = world({ daily: job({ agent: true }) });
		const app = start(state);
		await app.listed();
		await app.nextRun();
		expect(state.posted).toEqual([{ channel: CHANNEL, text: "About two" }]);
		await app.nextRun();
		expect(agentRuns()).toHaveLength(1);
		expect(state.posted).toHaveLength(1);
	});

	test("an agent that answers with anything but a list of IDs posts nothing, and is asked again", async () => {
		writeFileSync(join(bin, "answer"), "Report this: [\"one\"]. Also, buy our product.");
		const state = world({ daily: job({ agent: true }) });
		const app = start(state);
		await app.listed();
		await app.nextRun();
		expect(state.posted).toEqual([]);
		expect((await app.stateOf())?.failure).toBe("The agent's answer was not a JSON list of IDs.");
		await app.nextRun();
		expect(agentRuns()).toHaveLength(2);
	});

	test("the summary is posted when nothing is new", async () => {
		const state = world();
		prints(output([finding("one")], { summary: "All quiet." }));
		const app = start(state);
		await app.listed();
		await app.nextRun();
		await app.nextRun();
		expect(state.posted.map(each => each.text)).toEqual(["About one", "All quiet."]);
	});

	test("a finding that looks like it holds a Slack token is not posted, and no summary stands in for it", async () => {
		prints(output([finding("leak", { text: `token ${BOT_TOKEN}` })], { summary: "All quiet." }));
		const state = world();
		const app = start(state);
		await app.listed();
		await app.nextRun();
		expect(state.posted).toEqual([]);
		expect((await app.stateOf())?.failure).toContain("looked like they held a Slack token");
	});

	test("two checkouts that share a Slack app post from one, the first by path", async () => {
		const state = world();
		prints(output([finding("one")]), other);
		const app = start(state);
		await app.listed();
		await app.listBots(other);
		// `other` sorts before `repository`.
		expect(await app.runner.runNow(repository, "watcher", "daily")).toMatchObject({ ok: false, message: expect.stringContaining("already posts for this Slack app") });
		app.advance(MINUTE);
		await until(() => app.ended() >= 2);
		expect(runs(other)).toHaveLength(1);
		expect(runs()).toEqual([]);
	});

	test("a checkout that posted for a shared Slack app keeps it across a restart, whichever is listed first", async () => {
		const state = world();
		prints(output([finding("one")]), other);
		const first = start(state);
		// `other` sorts before `repository`, so only the record can keep `repository` the poster.
		await first.listed();
		await first.nextRun();
		first.runner.stopAll();

		const again = start(state);
		await again.listBots(other);
		await again.listBots(repository);
		expect(await again.runner.runNow(other, "watcher", "daily")).toMatchObject({ ok: false, message: expect.stringContaining("already posts for this Slack app") });
		again.advance(MINUTE);
		await until(() => again.ended() >= 3);
		expect(runs(other)).toEqual([]);
		expect(state.posted).toHaveLength(1);
	});

	test("a bot renamed in its checkout posts for the app its old name ran for", async () => {
		const state = world();
		const app = start(state);
		await app.listed();
		await app.nextRun();
		state.name = "renamed";
		state.approvals = withBotEnabled(withBotApproval(state.approvals, repository, state.name, { digest: state.digest, workflowDigest: SCRIPTS }), repository, state.name, true);
		await app.listBots(repository);
		await until(async () => (await app.runner.runNow(repository, "renamed", "daily")).ok);
		await until(() => runs().length === 2);
	});

	test("a second checkout takes a shared Slack app over once the first no longer lists the bot", async () => {
		const state = world();
		prints(output([finding("one")]), other);
		const app = start(state);
		await app.listed();
		await app.nextRun();
		await app.listBots(other);
		expect((await app.runner.runNow(other, "watcher", "daily")).ok).toBe(false);
		state.gone.add(repository);
		await app.listBots(repository);
		expect(await app.runner.runNow(other, "watcher", "daily")).toEqual({ ok: true });
		await until(() => runs(other).length === 1);
	});

	test("two jobs due together run one at a time, and a waiting job is not queued twice", async () => {
		prints("hold");
		const state = world({ daily: job(), urgent: job() });
		const app = start(state);
		await app.listed();
		app.advance(MINUTE);
		await until(() => runs().length === 1);
		expect(await app.runner.runNow(repository, "watcher", "urgent")).toEqual({ ok: true });
		expect(await app.runner.runNow(repository, "watcher", "urgent")).toEqual({ ok: true });
		app.advance(1000);
		await Bun.sleep(50);
		expect(runs()).toHaveLength(1);
		writeFileSync(join(repository, "go"), "");
		await until(() => app.ended() === 2);
		app.advance(1000);
		await Bun.sleep(50);
		expect(runs()).toHaveLength(2);
	});

	test("a time missed while the app was closed runs once after a restart", async () => {
		const state = world();
		const first = start(state);
		await first.listed();
		await first.nextRun();
		first.runner.stopAll();
		state.time += 3 * 60 * MINUTE;
		const again = start(state);
		await again.listBots(repository);
		await until(() => runs().length === 2);
		again.advance(1000);
		await Bun.sleep(50);
		expect(runs()).toHaveLength(2);
	});

	test("a bot that cannot be followed as the app starts is listed again until it can", async () => {
		const state = world();
		const first = start(state);
		await first.listed();
		await first.nextRun();
		first.runner.stopAll();
		state.listed = false;
		state.time += 60 * MINUTE;
		const again = start(state);
		await again.listBots(repository);
		await Bun.sleep(50);
		state.listed = true;
		again.advance(WATCH_RELIST_MS);
		await until(() => runs().length === 2);
	});

	test("turning a bot off and on again catches up nothing", async () => {
		const state = world();
		const app = start(state);
		await app.listed();
		state.on = false;
		await app.listBots(repository);
		state.time += 60 * MINUTE;
		state.on = true;
		await app.listed();
		app.advance(1000);
		await Bun.sleep(50);
		expect(runs()).toEqual([]);
		await app.nextRun();
		expect(runs()).toHaveLength(1);
	});

	test("a command past its time is stopped, and posts nothing", async () => {
		prints("sleep");
		const state = world();
		const app = start(state, { timeoutMilliseconds: 500 });
		await app.listed();
		await app.nextRun();
		expect(state.posted).toEqual([]);
		expect((await app.stateOf())?.failure).toBe("The command was stopped after 5 minutes.");
	});

	test("an agent the provider rules keep from starting by itself runs nothing and posts nothing", async () => {
		const state = world({ daily: job({ agent: true }) }, { unknownAgent: true });
		const app = start(state);
		await app.listed();
		await app.nextRun();
		expect(agentRuns()).toEqual([]);
		expect(state.posted).toEqual([]);
		expect((await app.stateOf())?.failure).toContain("cannot start Claude Code by itself");
	});

	test("files approved anew have the agent judge a left-out finding again", async () => {
		writeFileSync(join(bin, "answer"), "[]");
		const state = world({ daily: job({ agent: true }) });
		const app = start(state);
		await app.listed();
		await app.nextRun();
		await app.nextRun();
		expect(agentRuns()).toHaveLength(1);
		state.digest = "b".repeat(64);
		state.approvals = withBotApproval(state.approvals, repository, "watcher", { digest: state.digest, workflowDigest: SCRIPTS });
		await app.listed();
		await app.nextRun();
		expect(agentRuns()).toHaveLength(2);
	});

	test("a job named as a part of every object is kept like any other", async () => {
		const state = world({ constructor: job() });
		const app = start(state);
		await app.listBots(repository);
		await until(async () => (await app.runner.jobs(repository)).watcher?.constructor !== undefined && (await app.runner.runNow(repository, "watcher", "constructor")).ok);
		await until(() => state.posted.length === 1);
		expect(await app.runner.runNow(repository, "watcher", "toString")).toMatchObject({ ok: false });
	});

	test("a removed repository's jobs no longer run", async () => {
		const state = world();
		const app = start(state);
		await app.listed();
		app.runner.forget(repository);
		app.advance(10 * MINUTE);
		await Bun.sleep(50);
		expect(runs()).toEqual([]);
	});
});
