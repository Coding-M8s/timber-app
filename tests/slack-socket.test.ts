import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSlackApi } from "../src/bun/slack-api";
import { type SlackBots, type SlackBotsOptions, createSlackBots } from "../src/bun/slack-bots";
import { SLACK_TICK_MS, type SlackSocketLike, type SlackSocketOptions, type SlackWait, createSlackSocket } from "../src/bun/slack-socket";
import { type SlackTokens, createSlackTokens } from "../src/bun/slack-tokens";
import type { BotList, BotSettings, ListedBot } from "../src/shared/bots";
import type { BotSlack, SlackActivity } from "../src/shared/slack";
import { SLACK_THREAD_STOP, type SlackCall } from "../src/shared/slack-events";

// Tokens shaped as Slack's, put together here so no file holds one that a secret scanner would take for real.
const token = (kind: string, rest: string) => `${kind}-${rest}`;
const APP = "A0456KLMNP";
const BOT_TOKEN = token("xoxb", "1111-2222-secretbot");
const APP_TOKEN = token("xapp", `1-${APP}-3333-secretapp`);
const TEAM = "T0123ABCDE";
const OWNER = "U0123ABCDE";
const CALLER = "U0CALLER01";
const SELF_USER = "U0SELFBOT1";
const SELF_BOT = "B0SELFBOT1";
const CHANNEL = "C0SECURITY";
const SECRET_TEXT = "the private wiki password is hunter2";

/** A clock whose timers run only when it is moved on, in order. `jump` moves it without running any, as a machine asleep. */
function fakeClock() {
	let at = 1_000_000;
	let timers: { at: number; run: () => void; live: boolean }[] = [];
	const delays: number[] = [];
	const wait: SlackWait = (ms, run) => {
		const timer = { at: at + ms, run, live: true };
		timers.push(timer);
		if (ms !== SLACK_TICK_MS) delays.push(ms);
		return () => {
			timer.live = false;
		};
	};
	async function advance(ms: number): Promise<void> {
		const target = at + ms;
		for (;;) {
			timers = timers.filter(timer => timer.live);
			const next = timers.filter(timer => timer.at <= target).sort((a, b) => a.at - b.at)[0];
			if (next === undefined) break;
			// A timer overdue after a jump runs late, at the time it is now.
			at = Math.max(at, next.at);
			next.live = false;
			next.run();
			await settle();
		}
		at = target;
	}
	return { wait, now: () => at, advance, jump: (ms: number) => void (at += ms), delays };
}

const settle = async () => {
	for (let round = 0; round < 10; round += 1) await new Promise(resolve => setTimeout(resolve, 0));
};

const hello = { type: "hello" };

class FakeSocket implements SlackSocketLike {
	sent: string[] = [];
	closed = false;
	answersPings = true;
	private listeners = new Map<string, ((event: { data?: unknown }) => void)[]>();
	constructor(readonly url: string) {}
	send(data: string) {
		this.sent.push(data);
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		this.emit("close");
	}
	ping() {
		if (this.answersPings) this.emit("pong");
	}
	addEventListener(type: string, listener: (event: { data?: unknown }) => void) {
		this.listeners.set(type, [...this.listeners.get(type) ?? [], listener]);
	}
	emit(type: string, data?: unknown) {
		for (const listener of this.listeners.get(type) ?? []) listener({ data });
	}
	/** Slack sends an envelope. */
	envelope(value: object) {
		this.emit("message", JSON.stringify(value));
	}
	/** Say hello once the socket's listeners are in place, as Slack does on connecting. */
	withHello(): this {
		queueMicrotask(() => this.envelope(hello));
		return this;
	}
	/** The socket drops from the other side. */
	drop() {
		this.close();
	}
}

const mentionEnvelope = (id: string, fields: Record<string, unknown> = {}) => ({
	envelope_id: id, type: "events_api",
	payload: { event: { type: "app_mention", user: CALLER, channel: CHANNEL, ts: "1700000000.000100", text: `<@${SELF_USER}> ${SECRET_TEXT}`, ...fields } },
});

describe("createSlackSocket", () => {
	let clock: ReturnType<typeof fakeClock>;
	let sockets: FakeSocket[];
	let opens: number;
	let openFails: (attempt: number) => Error | null;
	let events: unknown[];
	let states: unknown[];

	function connect(extra: Partial<SlackSocketOptions> = {}) {
		return createSlackSocket({
			open: async () => {
				opens += 1;
				const failure = openFails(opens);
				if (failure !== null) throw failure;
				return `wss://wss-primary.slack.com/link/?ticket=t${opens}`;
			},
			connect: url => {
				const socket = new FakeSocket(url);
				sockets.push(socket);
				return socket;
			},
			onEvent: payload => events.push(payload),
			onState: state => states.push(state),
			wait: clock.wait, now: clock.now,
			...extra,
		});
	}

	const last = () => sockets[sockets.length - 1]!;

	beforeEach(() => {
		clock = fakeClock();
		sockets = [];
		opens = 0;
		openFails = () => null;
		events = [];
		states = [];
	});

	test("acknowledges an envelope before handling it", async () => {
		let sentWhenHandled: string[] = [];
		connect({ onEvent: () => void (sentWhenHandled = [...last().sent]) });
		await settle();
		last().envelope(hello);
		last().envelope(mentionEnvelope("env-1"));
		expect(sentWhenHandled).toEqual([JSON.stringify({ envelope_id: "env-1" })]);
	});

	test("acknowledges every envelope, and hands on only events", async () => {
		connect();
		await settle();
		last().envelope({ envelope_id: "env-2", type: "slash_commands", payload: {} });
		expect(last().sent).toEqual([JSON.stringify({ envelope_id: "env-2" })]);
		expect(events).toEqual([]);
	});

	test("an envelope sent again is acknowledged again and handled once", async () => {
		connect();
		await settle();
		last().envelope(hello);
		last().envelope(mentionEnvelope("env-3"));
		last().envelope(mentionEnvelope("env-3"));
		expect(last().sent).toHaveLength(2);
		expect(events).toHaveLength(1);
	});

	test("reconnects at once with a new address on `disconnect`", async () => {
		connect();
		await settle();
		last().envelope(hello);
		await clock.advance(61_000);
		const first = last();
		first.envelope({ type: "disconnect", reason: "refresh_requested" });
		await settle();
		expect(first.closed).toBe(true);
		expect(sockets).toHaveLength(2);
		expect(last().url).not.toBe(first.url);
		expect(clock.delays).toEqual([]);
	});

	test("a `disconnect` soon after `hello` backs off, so Slack is not asked in a loop", async () => {
		connect();
		await settle();
		last().envelope(hello);
		last().envelope({ type: "disconnect", reason: "refresh_requested" });
		await settle();
		expect(sockets).toHaveLength(1);
		expect(clock.delays).toEqual([1_000]);
		await clock.advance(1_000);
		expect(sockets).toHaveLength(2);
	});

	test("a socket that cannot be made is tried again", async () => {
		let made = 0;
		connect({
			connect: url => {
				made += 1;
				if (made === 1) throw new SyntaxError("bad address");
				const socket = new FakeSocket(url);
				sockets.push(socket);
				return socket;
			},
		});
		await settle();
		expect(states).toEqual([{ connected: false, retrying: true, reason: "bad address" }]);
		await clock.advance(1_000);
		expect(sockets).toHaveLength(1);
	});

	test("an acknowledgement that cannot be sent hands nothing on", async () => {
		connect();
		await settle();
		last().send = () => {
			throw new Error("closing");
		};
		last().envelope(mentionEnvelope("env-5"));
		expect(events).toEqual([]);
	});

	test("`link_disabled` gives up, saying why", async () => {
		connect();
		await settle();
		last().envelope(hello);
		last().envelope({ type: "disconnect", reason: "link_disabled" });
		await clock.advance(10 * 60_000);
		expect(opens).toBe(1);
		expect(states.at(-1)).toMatchObject({ connected: false, retrying: false, reason: expect.stringContaining("Socket Mode is turned off") });
	});

	test("backs off 1s, 2s, 4s, and so on up to 60s while Slack cannot be reached", async () => {
		openFails = () => new TypeError("network down");
		connect();
		await settle();
		await clock.advance(5 * 60_000);
		expect(clock.delays.slice(0, 9)).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000, 60_000]);
		expect(states[0]).toMatchObject({ connected: false, retrying: true });
	});

	test("a drop soon after connecting keeps backing off; after a connected minute it starts from 1s", async () => {
		openFails = attempt => attempt <= 3 ? new TypeError("network down") : null;
		connect();
		await settle();
		await clock.advance(1_000 + 2_000 + 4_000);
		expect(sockets).toHaveLength(1);
		last().envelope(hello);
		last().drop();
		expect(clock.delays.at(-1)).toBe(8_000);
		await clock.advance(8_000);
		last().envelope(hello);
		await clock.advance(61_000);
		last().drop();
		expect(clock.delays.at(-1)).toBe(1_000);
	});

	test("stop closes the socket and opens no other", async () => {
		const socket = connect();
		await settle();
		last().envelope(hello);
		socket.stop();
		expect(last().closed).toBe(true);
		await clock.advance(10 * 60_000);
		expect(opens).toBe(1);
	});

	test("after the machine sleeps, opens a new address at once, and a message sent again is not handled twice", async () => {
		connect();
		await settle();
		last().envelope(hello);
		last().envelope(mentionEnvelope("env-4"));
		const before = last();
		clock.jump(30 * 60_000);
		await clock.advance(SLACK_TICK_MS);
		expect(before.closed).toBe(true);
		expect(sockets).toHaveLength(2);
		last().envelope(hello);
		// Slack sends again what it thinks was missed while the machine slept.
		last().envelope(mentionEnvelope("env-4"));
		expect(events).toHaveLength(1);
	});

	test("a socket that goes quiet (no pong) is replaced", async () => {
		connect();
		await settle();
		last().envelope(hello);
		last().answersPings = false;
		await clock.advance(3 * SLACK_TICK_MS);
		expect(sockets[0]!.closed).toBe(true);
		expect(sockets.length).toBeGreaterThan(1);
	});

	test("an app-level token Slack refuses is not tried again", async () => {
		const { SlackError } = await import("../src/bun/slack-api");
		openFails = () => new SlackError("apps.connections.open", "invalid_auth");
		connect();
		await settle();
		await clock.advance(10 * 60_000);
		expect(opens).toBe(1);
		expect(states).toEqual([{ connected: false, retrying: false, reason: "Slack refused the app-level token: invalid_auth. Connect Slack again." }]);
	});
});

describe("createSlackBots", () => {
	const REPOSITORY = "/work/project";
	const SLACK: BotSlack = { mode: "issue", app: APP, owner: OWNER, channels: null, direct: true, callers: [CALLER] };
	let folder: string;
	let tokens: SlackTokens;
	let clock: ReturnType<typeof fakeClock>;
	let sockets: FakeSocket[];
	let asked: { method: string; form: URLSearchParams }[];
	let threadMessages: { ts: string; bot_id?: string; user?: string; text: string }[];
	let calls: SlackCall[];
	let logged: string[];
	let slackOf: Map<string, BotSlack>;
	let list: BotList;
	/** Answers that replace the usual ones, by method. */
	let answering: Record<string, unknown>;

	const listed = (name: string, fields: Partial<ListedBot> = {}): ListedBot =>
		({ name, path: `${REPOSITORY}/.timber/bots/${name}.md`, digest: "a".repeat(64), workflowDigest: "b".repeat(64), settings: { name } as BotSettings, error: null, approval: "approved", on: true, ...fields }) as ListedBot;

	function holdTokens(repository: string, bot: string) {
		expect(tokens.setBot(repository, bot, { app: APP, team: TEAM, user: OWNER, owner: OWNER, botToken: BOT_TOKEN, appToken: APP_TOKEN })).toBeNull();
	}

	function manager(extra: Partial<SlackBotsOptions> = {}) {
		const bots = createSlackBots({
			tokens,
			api: createSlackApi({
				fetch: async (url, init) => {
					const method = new URL(url).pathname.replace("/api/", "");
					const form = new URLSearchParams(init.method === "GET" ? new URL(url).search : String(init.body ?? ""));
					asked.push({ method, form });
					const answers: Record<string, unknown> = {
						"apps.connections.open": { ok: true, url: `wss://wss-primary.slack.com/link/?ticket=t${asked.length}` },
						"auth.test": { ok: true, team_id: TEAM, user_id: SELF_USER, bot_id: SELF_BOT },
						"reactions.add": { ok: true },
						"chat.postEphemeral": { ok: true },
						"chat.postMessage": { ok: true, ts: "1700000001.000200" },
						"conversations.replies": { ok: true, messages: threadMessages },
						"users.info": form.get("user") === CALLER ? { ok: true, user: { id: CALLER, name: "ada", profile: { display_name: "Ada" } } } : { ok: false, error: "user_not_found" },
						"chat.getPermalink": { ok: true, permalink: `https://example.slack.com/archives/${CHANNEL}/p1700000000000100` },
					};
					return new Response(JSON.stringify(answering[method] ?? answers[method] ?? { ok: false, error: "unknown_method" }));
				},
			}),
			slackOf: bot => slackOf.get(bot.name) ?? null,
			ownerName: async () => "Sam",
			relist: async repository => {
				bots.sync(repository, list);
				return list;
			},
			onIssueCall: call => calls.push(call),
			openSocket: options => createSlackSocket({
				...options,
				connect: url => {
					const socket = new FakeSocket(url);
					sockets.push(socket);
					return socket;
				},
				wait: clock.wait, now: clock.now,
			}),
			log: line => logged.push(line),
			now: clock.now,
			...extra,
		});
		return bots;
	}

	const count = (method: string) => asked.filter(entry => entry.method === method).length;

	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "slack-socket-"));
		tokens = createSlackTokens(join(folder, "slack-tokens.json"));
		clock = fakeClock();
		sockets = [];
		asked = [];
		threadMessages = [];
		calls = [];
		logged = [];
		slackOf = new Map([["ticket-bot", SLACK]]);
		list = { state: "listed", slack: true, bots: [listed("ticket-bot")] };
		answering = {};
	});

	afterEach(() => {
		rmSync(folder, { recursive: true, force: true });
	});

	test("opens no socket without saved tokens", async () => {
		const bots = manager();
		bots.sync(REPOSITORY, list);
		await settle();
		expect(sockets).toHaveLength(0);
		expect(count("apps.connections.open")).toBe(0);
	});

	test("opens no socket for a bot that is off, not approved, has no slack block, or names another app", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		const bots = manager();
		bots.sync(REPOSITORY, { state: "listed", slack: true, bots: [listed("ticket-bot", { on: false })] });
		bots.sync(REPOSITORY, { state: "listed", slack: true, bots: [listed("ticket-bot", { approval: "needs-approval" })] });
		slackOf.set("ticket-bot", { ...SLACK, app: "A0OTHERAPP" });
		bots.sync(REPOSITORY, list);
		slackOf.clear();
		bots.sync(REPOSITORY, list);
		await settle();
		expect(sockets).toHaveLength(0);
	});

	test("answer bots get no socket until something takes their calls", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		slackOf.set("ticket-bot", { ...SLACK, mode: "answer" });
		manager().sync(REPOSITORY, list);
		await settle();
		expect(sockets).toHaveLength(0);
		const answered: SlackCall[] = [];
		manager({ onAnswerCall: call => answered.push(call) }).sync(REPOSITORY, list);
		await settle();
		expect(sockets).toHaveLength(1);
	});

	test("an answer call carries the bot's agent and body as listed, and its thread so far is read by name", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		slackOf.set("ticket-bot", { ...SLACK, mode: "answer" });
		list = { state: "listed", slack: true, bots: [listed("ticket-bot", { settings: { name: "ticket-bot", agent: "Codex", instructions: "Answer about CI." } as BotSettings })] };
		const answered: { call: SlackCall; bot: { agent: string | null; instructions: string } }[] = [];
		const bots = manager({ onAnswerCall: (call, bot) => answered.push({ call, bot }) });
		bots.sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1", { user: OWNER, ts: "1700000000.000300", thread_ts: "1700000000.000100" }));
		await settle();
		expect(answered.map(each => each.bot)).toEqual([{ agent: "Codex", instructions: "Answer about CI." }]);
		expect(calls).toEqual([]);
		threadMessages = [
			{ ts: "1700000000.000100", user: CALLER, text: "Is CI red?" },
			{ ts: "1700000000.000200", bot_id: SELF_BOT, user: SELF_USER, text: "It was yesterday." },
			{ ts: "1700000000.000300", user: CALLER, text: `<@${SELF_USER}> why?` },
			{ ts: "1700000000.000400", user: CALLER, text: "later" },
		];
		expect(await bots.thread(answered[0]!.call)).toEqual([{ who: "Ada", text: "Is CI red?" }, { who: "ticket-bot", text: "It was yesterday." }]);
		// A call at the top of a channel has no thread yet.
		expect(await bots.thread({ ...answered[0]!.call, threadTs: answered[0]!.call.ts })).toEqual([]);
		// A bot that now makes issues, or no longer listens here, gives no thread: its waiting call runs nothing.
		slackOf.set("ticket-bot", { ...SLACK, mode: "issue" });
		bots.sync(REPOSITORY, list);
		expect(await bots.thread(answered[0]!.call)).toBeNull();
		bots.drop(REPOSITORY, "ticket-bot");
		expect(await bots.thread(answered[0]!.call)).toBeNull();
	});

	test("an answer bot runs nothing for a listed teammate, who is told whom it answers", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		slackOf.set("ticket-bot", { ...SLACK, mode: "answer" });
		const answered: SlackCall[] = [];
		manager({ onAnswerCall: call => answered.push(call) }).sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1"));
		await settle();
		expect(answered).toEqual([]);
		expect(count("reactions.add")).toBe(0);
		expect(asked.find(entry => entry.method === "chat.postEphemeral")!.form.get("text")).toBe("@ticket-bot answers only Sam, on their own sign-in. Connect your own bot to ask.");
	});

	test("the owner is who connected the bot here, not what an edited file says", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		slackOf.set("ticket-bot", { ...SLACK, owner: CALLER });
		manager().sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1"));
		sockets[0]!.envelope(mentionEnvelope("env-2", { user: OWNER, ts: "1700000000.000200" }));
		await settle();
		expect(calls.map(call => [call.caller, call.teammate])).toEqual([[CALLER, true], [OWNER, false]]);
	});

	test("opens one socket per app: a second checkout holding the same app opens none", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		holdTokens("/work/project-copy", "ticket-bot");
		const bots = manager();
		bots.sync(REPOSITORY, list);
		bots.sync("/work/project-copy", list);
		bots.sync(REPOSITORY, list);
		await settle();
		expect(sockets).toHaveLength(1);
		expect(count("apps.connections.open")).toBe(1);
	});

	test("turning the bot off, Disconnect, removing the repository, and quitting close its socket", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		const bots = manager();
		bots.sync(REPOSITORY, list);
		await settle();
		bots.sync(REPOSITORY, { state: "listed", slack: true, bots: [listed("ticket-bot", { on: false })] });
		expect(sockets[0]!.closed).toBe(true);
		bots.sync(REPOSITORY, list);
		await settle();
		bots.drop(REPOSITORY, "ticket-bot");
		expect(sockets[1]!.closed).toBe(true);
		bots.sync(REPOSITORY, list);
		await settle();
		bots.forget(REPOSITORY);
		expect(sockets[2]!.closed).toBe(true);
		bots.sync(REPOSITORY, list);
		await settle();
		bots.stopAll();
		expect(sockets[3]!.closed).toBe(true);
		await clock.advance(10 * 60_000);
		expect(sockets).toHaveLength(4);
	});

	test("a list that failed changes nothing", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		const bots = manager();
		bots.sync(REPOSITORY, list);
		await settle();
		bots.sync(REPOSITORY, { state: "failed", message: "Timber is busy" });
		expect(sockets[0]!.closed).toBe(false);
	});

	test("a call reacts with eyes and hands on the SlackCall, logging no text", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		manager().sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1"));
		await settle();
		expect(calls).toEqual([{ repository: REPOSITORY, bot: "ticket-bot", mode: "issue", caller: CALLER, channel: CHANNEL, ts: "1700000000.000100", threadTs: "1700000000.000100", text: SECRET_TEXT, permalink: `https://example.slack.com/archives/${CHANNEL}/p1700000000000100`, teammate: true }]);
		expect(Object.fromEntries(asked.find(entry => entry.method === "chat.getPermalink")!.form)).toEqual({ channel: CHANNEL, message_ts: "1700000000.000100" });
		const reaction = asked.find(entry => entry.method === "reactions.add")!;
		expect(Object.fromEntries(reaction.form)).toEqual({ channel: CHANNEL, timestamp: "1700000000.000100", name: "eyes" });
		expect(logged.join("\n")).not.toContain("hunter2");
		expect(logged.join("\n")).not.toContain("secret");
		expect(logged.join("\n")).not.toContain("ticket=");
	});

	test("a message whose link Slack does not give is still handed on, without one", async () => {
		answering = { "chat.getPermalink": { ok: false, error: "channel_not_found" } };
		holdTokens(REPOSITORY, "ticket-bot");
		manager().sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1"));
		await settle();
		expect(calls.map(call => call.permalink)).toEqual([null]);
		expect(logged.join("\n")).toContain("could not read a message's link");
	});

	test("one message heard twice, under two envelopes, calls once", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		manager().sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1"));
		sockets[0]!.envelope(mentionEnvelope("env-2"));
		await settle();
		expect(calls).toHaveLength(1);
	});

	test("a caller taken out of the file since the socket opened calls nothing", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		manager().sync(REPOSITORY, list);
		await settle();
		slackOf.set("ticket-bot", { ...SLACK, callers: ["U0SOMEONE1"] });
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1"));
		await settle();
		expect(calls).toEqual([]);
		expect(count("reactions.add")).toBe(0);
	});

	test("an unlisted person is told who to ask once an hour, seen by them only", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		manager().sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1", { user: "U0STRANGE1", ts: "1.1" }));
		await settle();
		sockets[0]!.envelope(mentionEnvelope("env-2", { user: "U0STRANGE1", ts: "1.2" }));
		await settle();
		expect(count("chat.postEphemeral")).toBe(1);
		const refusal = asked.find(entry => entry.method === "chat.postEphemeral")!;
		expect(refusal.form.get("text")).toBe("Only people Sam has added can ask @ticket-bot. Ask Sam.");
		expect(refusal.form.get("user")).toBe("U0STRANGE1");
		// A top-level message has no thread yet, where Slack would not show it.
		expect(refusal.form.has("thread_ts")).toBe(false);
		expect(calls).toEqual([]);
	});

	test("a call that cannot be checked against a new list calls nothing", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		manager({ relist: async () => ({ state: "failed", message: "Timber is busy" }) }).sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1"));
		await settle();
		expect(calls).toEqual([]);
		expect(count("reactions.add")).toBe(0);
	});

	test("the window hears who called and who was refused, by name or by ID, and replies; never a message's text", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		const activities: SlackActivity[] = [];
		const bots = manager({ onActivity: activity => activities.push(activity) });
		bots.sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1"));
		await settle();
		sockets[0]!.envelope(mentionEnvelope("env-2", { user: "U0STRANGE1", ts: "1.1" }));
		await settle();
		const thread = { channel: CHANNEL, threadTs: "1700000000.000100" };
		await bots.reply(REPOSITORY, "ticket-bot", thread, "Made ABC-1");
		threadMessages = [{ ts: "1.0", text: "x" }];
		answering = { "chat.postMessage": { ok: false, error: "not_in_channel" } };
		await bots.reply(REPOSITORY, "ticket-bot", thread, "Made ABC-2");
		const of = { repository: REPOSITORY, bot: "ticket-bot" };
		expect(activities).toEqual([
			{ ...of, kind: "called", who: "Ada" },
			// A name Slack does not give shows as the member ID.
			{ ...of, kind: "refused", who: "U0STRANGE1" },
			{ ...of, kind: "replied" },
			{ ...of, kind: "reply-failed", reason: "Slack refused chat.postMessage: not_in_channel." },
		]);
		expect(JSON.stringify(activities)).not.toContain(SECRET_TEXT);
		expect(JSON.stringify(activities)).not.toMatch(/xox|xapp|Made ABC/u);
	});

	test("a call in a thread at its bot limit is not handed on, and the stop message is posted once", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		manager().sync(REPOSITORY, list);
		await settle();
		threadMessages = Array.from({ length: 20 }, (_, index) => ({ ts: `1.${index}`, bot_id: "B0OTHERBT1", text: "done" }));
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope(mentionEnvelope("env-1", { user: CALLER, bot_id: undefined, thread_ts: "1.0", ts: "1.30" }));
		await settle();
		threadMessages = [...threadMessages, { ts: "1.31", bot_id: SELF_BOT, text: SLACK_THREAD_STOP }];
		sockets[0]!.envelope(mentionEnvelope("env-2", { thread_ts: "1.0", ts: "1.32" }));
		await settle();
		expect(calls).toEqual([]);
		expect(count("reactions.add")).toBe(0);
		expect(asked.filter(entry => entry.method === "chat.postMessage").map(entry => entry.form.get("text"))).toEqual([SLACK_THREAD_STOP]);
	});

	test("a socket that gave up is tried again with the next list", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		const bots = manager();
		bots.sync(REPOSITORY, list);
		await settle();
		sockets[0]!.envelope(hello);
		sockets[0]!.envelope({ type: "disconnect", reason: "link_disabled" });
		expect(bots.lost(REPOSITORY, "ticket-bot")).toContain("Socket Mode is turned off");
		bots.sync(REPOSITORY, list);
		await settle();
		expect(sockets).toHaveLength(2);
		sockets[1]!.envelope(hello);
		expect(bots.lost(REPOSITORY, "ticket-bot")).toBeNull();
	});

	describe("onStateChanged", () => {
		/** A manager whose socket refuses to open while `refusing.on`, with every repository it tells about, and what `lost` answered then. */
		function watched() {
			const refusing = { on: true, reason: "network down" };
			const told: string[] = [];
			const seen: (string | null)[] = [];
			const bots: SlackBots = createSlackBots({
				tokens, api: { ...createSlackApi(), openConnection: async () => {
					if (refusing.on) throw new TypeError(refusing.reason);
					return { url: "wss://wss-primary.slack.com/link/?ticket=t" };
				} },
				slackOf: bot => slackOf.get(bot.name) ?? null, ownerName: async () => "Sam", relist: async () => list, onIssueCall: () => {},
				openSocket: options => createSlackSocket({ ...options, connect: url => new FakeSocket(url).withHello(), wait: clock.wait, now: clock.now }),
				onStateChanged: repository => {
					told.push(repository);
					seen.push(bots.lost(repository, "ticket-bot"));
				},
				log: line => logged.push(line),
			});
			return { bots, refusing, told, seen };
		}

		test("tells once when Slack is lost, not again for the same reason, and once when it is back; the listener sees the new answer", async () => {
			holdTokens(REPOSITORY, "ticket-bot");
			const { bots, refusing, told, seen } = watched();
			bots.sync(REPOSITORY, list);
			await settle();
			expect(told).toEqual([REPOSITORY]);
			// The next failed try gives the same reason.
			await clock.advance(1_000);
			await clock.advance(2_000);
			expect(told).toEqual([REPOSITORY]);
			refusing.on = false;
			await clock.advance(10_000);
			expect(told).toEqual([REPOSITORY, REPOSITORY]);
			expect(seen).toEqual(["network down", null]);
		});

		test("a lost socket that is closed tells; closing one that is fine does not", async () => {
			holdTokens(REPOSITORY, "ticket-bot");
			const { bots, refusing, told } = watched();
			bots.sync(REPOSITORY, list);
			await settle();
			bots.drop(REPOSITORY, "ticket-bot");
			expect(told).toEqual([REPOSITORY, REPOSITORY]);
			expect(bots.lost(REPOSITORY, "ticket-bot")).toBeNull();
			refusing.on = false;
			bots.sync(REPOSITORY, list);
			await settle();
			bots.forget(REPOSITORY);
			expect(told).toHaveLength(2);
		});

		test("a socket that gave up and is started again by the next list with the same reason tells nothing", async () => {
			holdTokens(REPOSITORY, "ticket-bot");
			const { bots, told } = watched();
			bots.sync(REPOSITORY, list);
			await settle();
			sockets.length = 0;
			// A refused token gives up for good: only the next list tries again.
			const gaveUp = createSlackBots({
				tokens, api: createSlackApi({ fetch: async () => new Response(JSON.stringify({ ok: false, error: "invalid_auth" })) }),
				slackOf: bot => slackOf.get(bot.name) ?? null, ownerName: async () => "Sam", relist: async () => list, onIssueCall: () => {},
				openSocket: options => createSlackSocket({ ...options, connect: url => new FakeSocket(url).withHello(), wait: clock.wait, now: clock.now }),
				onStateChanged: repository => told.push(`given up: ${repository}`),
				log: line => logged.push(line),
			});
			gaveUp.sync(REPOSITORY, list);
			await settle();
			const before = told.length;
			expect(gaveUp.lost(REPOSITORY, "ticket-bot")).not.toBeNull();
			gaveUp.sync(REPOSITORY, list);
			await settle();
			expect(told).toHaveLength(before);
			gaveUp.stopAll();
			expect(told).toHaveLength(before);
		});
	});

	test("a second bot naming the same app gets no socket, and the log says so once", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		holdTokens(REPOSITORY, "other-bot");
		slackOf.set("other-bot", SLACK);
		const bots = manager();
		const both: BotList = { state: "listed", slack: true, bots: [listed("ticket-bot"), listed("other-bot")] };
		bots.sync(REPOSITORY, both);
		bots.sync(REPOSITORY, both);
		await settle();
		expect(sockets).toHaveLength(1);
		expect(logged.filter(line => line.includes("gets no socket"))).toEqual([`Slack: other-bot in ${REPOSITORY} gets no socket: ticket-bot in ${REPOSITORY} already listens for its Slack app.`]);
	});

	describe("reply", () => {
		const fromBots = (count: number) => Array.from({ length: count }, (_, index) => ({ ts: `1.${index}`, bot_id: "B0OTHERBT1", text: "done" }));
		const thread = { channel: CHANNEL, threadTs: "1700000000.000100" };

		async function connected() {
			holdTokens(REPOSITORY, "ticket-bot");
			const bots = manager();
			bots.sync(REPOSITORY, list);
			await settle();
			return bots;
		}

		test("19 bot messages in the thread: the reply is posted", async () => {
			const bots = await connected();
			threadMessages = fromBots(19);
			expect(await bots.reply(REPOSITORY, "ticket-bot", thread, "Made ABC-1")).toEqual({ outcome: "posted", ts: "1700000001.000200" });
			const posted = asked.filter(entry => entry.method === "chat.postMessage");
			expect(posted.map(entry => entry.form.get("text"))).toEqual(["Made ABC-1"]);
			expect(posted[0]!.form.get("thread_ts")).toBe(thread.threadTs);
		});

		test("20 bot messages: the stop message is posted exactly once, and nothing more", async () => {
			const bots = await connected();
			threadMessages = fromBots(20);
			expect(await bots.reply(REPOSITORY, "ticket-bot", thread, "Made ABC-1")).toEqual({ outcome: "stopped" });
			threadMessages = [...fromBots(20), { ts: "2.0", bot_id: SELF_BOT, text: SLACK_THREAD_STOP }];
			expect(await bots.reply(REPOSITORY, "ticket-bot", thread, "Made ABC-2")).toEqual({ outcome: "stopped" });
			expect(asked.filter(entry => entry.method === "chat.postMessage").map(entry => entry.form.get("text"))).toEqual([SLACK_THREAD_STOP]);
		});

		test("two replies at once never both count 19", async () => {
			const bots = await connected();
			threadMessages = fromBots(19);
			const posting = bots.reply(REPOSITORY, "ticket-bot", thread, "first");
			const after = bots.reply(REPOSITORY, "ticket-bot", thread, "second");
			await posting;
			threadMessages = [...fromBots(19), { ts: "2.0", bot_id: SELF_BOT, text: "first" }];
			expect(await after).toEqual({ outcome: "stopped" });
		});

		test("a bot with no socket here posts nothing", async () => {
			const bots = manager();
			expect(await bots.reply(REPOSITORY, "ticket-bot", thread, "hi")).toEqual({ outcome: "failed", message: "ticket-bot is not connected to Slack on this machine." });
			expect(count("chat.postMessage")).toBe(0);
		});
	});

	test("a socket that cannot reach Slack says why, and connected again it does not", async () => {
		holdTokens(REPOSITORY, "ticket-bot");
		let refuse = true;
		const bots = createSlackBots({
			tokens, api: { ...createSlackApi(), openConnection: async () => {
				if (refuse) throw new TypeError("network down");
				return { url: "wss://wss-primary.slack.com/link/?ticket=t" };
			} },
			slackOf: bot => slackOf.get(bot.name) ?? null, ownerName: async () => "Sam", relist: async () => list, onIssueCall: () => {},
			openSocket: options => createSlackSocket({ ...options, connect: url => new FakeSocket(url).withHello(), wait: clock.wait, now: clock.now }),
			log: line => logged.push(line),
		});
		bots.sync(REPOSITORY, list);
		await settle();
		expect(bots.lost(REPOSITORY, "ticket-bot")).toBe("network down");
		refuse = false;
		await clock.advance(1_000);
		expect(bots.lost(REPOSITORY, "ticket-bot")).toBeNull();
	});
});
