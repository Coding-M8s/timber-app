import type { BotList, ListedBot } from "../shared/bots";
import { messageOf } from "../shared/error-message";
import { type BotSlack, type SlackActivity, isSlackMemberId } from "../shared/slack";
import { SLACK_REFUSE_EVERY_MS, type SlackBotSelf, type SlackCall, type SlackDecision, type SlackEvent, decideSlackEvent, readSlackEvent, threadLimit, SLACK_THREAD_STOP } from "../shared/slack-events";
import type { SlackReplyResult } from "../shared/slack-items";
import type { ThreadLine } from "../shared/slack-answer";
import type { AnswerBot } from "./slack-answer";
import type { SlackApi, SlackMessage } from "./slack-api";
import { type SlackSocket, type SlackSocketOptions, createSlackSocket } from "./slack-socket";
import type { SlackTokens } from "./slack-tokens";

/**
 * The Slack bots this machine answers for (issue 671): one Socket Mode
 * connection (./slack-socket.ts) per bot that has a `slack` block, is on and
 * approved here, and whose app's tokens this machine holds. Never two for
 * one app: a second primary checkout of the same repository, holding the same
 * app, opens none. Each list of a repository's bots decides again, so turning
 * a bot off, a file that changed and is no longer approved, or Disconnect
 * closes its socket.
 *
 * A message that calls a bot is checked again against a new list (a list
 * that fails calls nothing) and against its thread's bot limit, then gets an
 * `eyes` reaction and is handed on as a `SlackCall` (an answer bot's with its
 * agent and body, to ./slack-answer.ts, which reads the thread with
 * `thread` and answers through `reply`); a person it does not answer (not
 * listed, or for an answer bot not the owner) is told so once an hour. Every reply goes through `reply`, which
 * stops at the same limit. Nothing here logs message text, a token, or the
 * socket's address.
 */

export interface SlackBotsOptions {
	tokens: SlackTokens;
	api: SlackApi;
	/** A listed bot's `slack` block, as Timber read it, or null without one. */
	slackOf: (bot: ListedBot) => BotSlack | null;
	/** The owner's display name, read once with the bot's own token (./slack-setup.ts), or null. */
	ownerName: (repository: string, bot: string) => Promise<string | null>;
	/** List a repository's bots again (and sync with the list), so a call is checked against the file as it is now. */
	relist: (repository: string) => Promise<BotList>;
	/** A call to an `issue` bot: for the window, which makes the issue (issue 673). */
	onIssueCall: (call: SlackCall) => void;
	/**
	 * A call to an `answer` bot (issue 674), with the agent its file names and
	 * its body, as listed when the call was checked. Without it, answer bots
	 * get no socket, so nobody is left waiting.
	 */
	onAnswerCall?: (call: SlackCall, bot: AnswerBot) => void;
	/** What a bot did, for its log in the window: who called or was refused, by name, and replies. Never message text. */
	onActivity?: (activity: SlackActivity) => void;
	/**
	 * A bot of the repository lost or found Slack, so what `lost` answers for
	 * it changed (issue 921). Not for a socket that is only tried again with
	 * the same reason, and not at quit.
	 */
	onStateChanged?: (repository: string) => void;
	openSocket?: (options: SlackSocketOptions) => SlackSocket;
	log?: (line: string) => void;
	now?: () => number;
}

export interface SlackBots {
	/** Open and close sockets for one repository's bots as listed. A list that failed changes nothing. */
	sync(repository: string, list: BotList): void;
	/** Close one bot's socket, after Disconnect or turning it off. */
	drop(repository: string, bot: string): void;
	/** Close a repository's sockets, when it leaves the list. */
	forget(repository: string): void;
	/** Close every socket, at quit. */
	stopAll(): void;
	/** Why a bot's socket cannot reach Slack, or null. */
	lost(repository: string, bot: string): string | null;
	/**
	 * A call's thread before the call, oldest first, each message named by its
	 * author's display name (the bot's own by the bot's name), read with the
	 * bot's token. Empty for a call at the top of a channel; null when the bot
	 * no longer listens here, or listens for another mode.
	 */
	thread(call: SlackCall): Promise<ThreadLine[] | null>;
	/** Post in a thread as a bot, unless the thread reached its bot limit. */
	reply(repository: string, bot: string, thread: { channel: string; threadTs: string }, text: string): Promise<SlackReplyResult>;
}

/** Pages of a thread read before a reply, 200 messages each. */
const THREAD_PAGES = 10;
/** Messages remembered per bot as handled, newest kept. */
const MESSAGES_KEPT = 1000;

interface Running {
	repository: string;
	bot: string;
	app: string;
	botToken: string;
	appToken: string;
	slack: BotSlack;
	owner: string | null;
	/** The agent the file names, and its body, as listed last. */
	answering: AnswerBot;
	socket: SlackSocket;
	/** The socket gave up (a refused token, Socket Mode turned off): the next list tries again. */
	gaveUp: boolean;
	/** Who the bot is in Slack, read once it is first needed. */
	self: Promise<Pick<SlackBotSelf, "user" | "botId" | "ownerName">> | null;
	refusedAt: Map<string, number>;
	/** Callers' display names by member ID, read once each with the bot's token (the ID when it cannot be read). */
	names: Map<string, Promise<string>>;
	/** Messages handled, by channel and time: one message may come as two events, or again after a reconnect. */
	handled: Set<string>;
	lost: string | null;
	/** Thread checks and replies, one at a time per bot (`inTurn`). */
	replies: Promise<unknown>;
	closed: boolean;
}

/** A bot to hear: its `slack` block, its app, its tokens, and its owner: whoever connected it on this machine, not what an edited file says. */
interface Want {
	slack: BotSlack;
	answering: AnswerBot;
	app: string;
	botToken: string;
	appToken: string;
	owner: string | null;
}

const keyOf = (repository: string, bot: string) => `${repository}\0${bot}`;

/** What an answer bot's run needs from its listed settings: the agent it names and its body. */
const answeringOf = (bot: ListedBot): AnswerBot => ({ agent: bot.settings?.agent ?? null, instructions: bot.settings?.instructions ?? "" });

export function createSlackBots(options: SlackBotsOptions): SlackBots {
	const { tokens, api, slackOf, ownerName, relist, onIssueCall, onAnswerCall, onActivity, onStateChanged } = options;
	const openSocket = options.openSocket ?? createSlackSocket;
	const log = options.log ?? (line => console.log(line));
	const now = options.now ?? Date.now;
	const running = new Map<string, Running>();
	/** Bots left without a socket because another bot already listens for their app, logged once each. */
	const sharing = new Set<string>();

	/** The reasons a repository's sockets are lost, by bot. */
	function lostOf(repository: string): Map<string, string> {
		const reasons = new Map<string, string>();
		for (const entry of running.values()) if (entry.repository === repository && entry.lost !== null) reasons.set(entry.bot, entry.lost);
		return reasons;
	}

	/** Run a change to a repository's sockets, and tell once if what `lost` answers for any of its bots changed. */
	function tellIfLostChanged(repository: string, change: () => void): void {
		const before = lostOf(repository);
		change();
		const after = lostOf(repository);
		if (before.size !== after.size || [...before].some(([bot, reason]) => after.get(bot) !== reason)) onStateChanged?.(repository);
	}

	function close(entry: Running): void {
		entry.closed = true;
		entry.socket.stop();
		running.delete(keyOf(entry.repository, entry.bot));
	}

	/** The `slack` block of a bot that may run here, on and approved, whose calls something takes; or null. */
	function slackToHear(bot: ListedBot): BotSlack | null {
		if (bot.settings === null || !bot.on || bot.approval !== "approved") return null;
		const slack = slackOf(bot);
		// A watch bot only posts (./watch-runner.ts): it has no socket.
		if (slack === null || slack.app === null || slack.mode === "watch") return null;
		return slack.mode === "answer" && onAnswerCall === undefined ? null : slack;
	}

	/** The bot's `slack` block and tokens when it should be heard on this machine: its app's tokens are held here. */
	function wanted(repository: string, bot: ListedBot): Want | null {
		const slack = slackToHear(bot);
		const held = slack === null ? null : tokens.bot(repository, bot.name);
		if (slack === null || held === null || held.app !== slack.app) return null;
		const { botToken, appToken } = held;
		return botToken === null || appToken === null ? null : { slack, answering: answeringOf(bot), app: held.app, botToken, appToken, owner: held.owner ?? slack.owner };
	}

	function selfOf(entry: Running): Promise<Pick<SlackBotSelf, "user" | "botId" | "ownerName">> {
		entry.self ??= (async () => {
			const who = await api.authTest(entry.botToken);
			const botId = who.botId;
			if (botId === null) throw new Error("the bot token is not a bot's");
			const named = await ownerName(entry.repository, entry.bot).catch(() => null);
			return { user: who.user, botId, ownerName: named ?? (entry.owner === null ? "its owner" : `<@${entry.owner}>`) };
		})();
		// A failure is asked again with the next message.
		entry.self.catch(() => {
			entry.self = null;
		});
		return entry.self;
	}

	/** A member's display name, read once per bot; a bot ID, or a name Slack does not give, shows as the ID. Never throws. */
	function nameOf(entry: Running, id: string): Promise<string> {
		let name = entry.names.get(id);
		if (name === undefined) {
			// Only a name read is kept: a failure is asked again with the next message.
			name = isSlackMemberId(id)
				? api.user(entry.botToken, id).then(member => member.displayName ?? member.realName ?? member.name, () => {
					entry.names.delete(id);
					return id;
				})
				: Promise.resolve(id);
			entry.names.set(id, name);
			if (entry.names.size > MESSAGES_KEPT) entry.names.delete(entry.names.keys().next().value as string);
		}
		return name;
	}

	/** Tell the window who called or was refused, by name, without waiting for the name. */
	function tellWho(entry: Running, kind: "called" | "refused", id: string): void {
		if (onActivity === undefined) return;
		void nameOf(entry, id).then(who => onActivity({ repository: entry.repository, bot: entry.bot, kind, who }));
	}

	async function decide(entry: Running, event: SlackEvent) {
		const self = await selfOf(entry);
		return decideSlackEvent(event, { ...self, name: entry.bot, slack: entry.slack, owner: entry.owner }, { refusedAt: entry.refusedAt }, now());
	}

	/** Whether a message is new to this bot, remembering it: one message may come as two events, or again after a reconnect. */
	function firstTime(entry: Running, event: SlackEvent): boolean {
		const message = `${event.channel}:${event.ts}`;
		if (entry.handled.has(message)) return false;
		entry.handled.add(message);
		if (entry.handled.size > MESSAGES_KEPT) entry.handled.delete(entry.handled.values().next().value as string);
		return true;
	}

	/** A call checked again against the file as it is now: a caller taken out, or a change not approved, calls nothing. */
	async function confirmed(entry: Running, event: SlackEvent): Promise<{ entry: Running; decision: SlackDecision } | null> {
		const list = await relist(entry.repository);
		// A list that failed proves nothing about the file now, so nothing is called.
		if (list.state === "failed") {
			log(`Slack: ${entry.bot} could not check a call against its file: ${list.message}`);
			return null;
		}
		const current = running.get(keyOf(entry.repository, entry.bot));
		if (current === undefined || current.closed) return null;
		return { entry: current, decision: await decide(current, event) };
	}

	async function refuse(entry: Running, decision: Extract<SlackDecision, { kind: "refuse" }>): Promise<void> {
		// Kept before posting, so a refusal Slack does not take is not tried with every message.
		const at = now();
		for (const [caller, refused] of entry.refusedAt) if (at - refused >= SLACK_REFUSE_EVERY_MS) entry.refusedAt.delete(caller);
		entry.refusedAt.set(decision.caller, at);
		// Slack shows an ephemeral message in a thread only once the thread is active, so a top-level message gets it beside.
		const { channel, caller: user, text, threadTs } = decision;
		await api.postEphemeral(entry.botToken, threadTs === null ? { channel, user, text } : { channel, user, text, threadTs })
			.catch(error => log(`Slack: ${entry.bot} could not tell ${decision.caller} who to ask: ${messageOf(error)}`));
		log(`Slack: ${entry.bot} refused ${decision.caller}.`);
		tellWho(entry, "refused", decision.caller);
	}

	async function call(entry: Running, decision: Extract<SlackDecision, { kind: "call" }>): Promise<void> {
		// A thread at its bot limit gets nothing more: no reply, and no work either.
		const limit = await inTurn(entry, () => passLimit(entry, { channel: decision.channel, threadTs: decision.threadTs }))
			.catch(error => log(`Slack: ${entry.bot} could not read a thread, so it was not called: ${messageOf(error)}`));
		if (limit !== "reply") return;
		log(`Slack: ${entry.bot} was called by ${decision.caller}.`);
		tellWho(entry, "called", decision.caller);
		await api.react(entry.botToken, { channel: decision.channel, ts: decision.ts, name: "eyes" })
			.catch(error => log(`Slack: ${entry.bot} could not react: ${messageOf(error)}`));
		const { caller, channel, ts, threadTs, text, teammate } = decision;
		// The issue's body links back to the message; without the link it still holds the text.
		const permalink = entry.slack.mode === "issue"
			? await api.permalink(entry.botToken, { channel, ts }).catch(error => {
				log(`Slack: ${entry.bot} could not read a message's link: ${messageOf(error)}`);
				return null;
			})
			: null;
		const handed: SlackCall = { repository: entry.repository, bot: entry.bot, mode: entry.slack.mode, caller, channel, ts, threadTs, text, permalink, teammate };
		if (handed.mode === "issue") onIssueCall(handed);
		else onAnswerCall?.(handed, entry.answering);
	}

	async function heard(entry: Running, payload: unknown): Promise<void> {
		const event = readSlackEvent(payload);
		if (event === null || !firstTime(entry, event)) return;
		const first = await decide(entry, event);
		const checked = first.kind === "call" ? await confirmed(entry, event) : { entry, decision: first };
		if (checked?.decision.kind === "refuse") await refuse(checked.entry, checked.decision);
		else if (checked?.decision.kind === "call") await call(checked.entry, checked.decision);
	}

	/** `lost` carries the reason of a socket that gave up and is tried again, so its state and log do not flicker. */
	function start(repository: string, bot: string, want: Want, lost: string | null): void {
		const entry: Running = {
			repository, bot, app: want.app, botToken: want.botToken, appToken: want.appToken, slack: want.slack, owner: want.owner, answering: want.answering, self: null,
			refusedAt: new Map(), names: new Map(), handled: new Set(), lost, replies: Promise.resolve(), closed: false, gaveUp: false,
			socket: undefined as unknown as SlackSocket,
		};
		running.set(keyOf(repository, bot), entry);
		entry.socket = openSocket({
			open: async () => (await api.openConnection(want.appToken)).url,
			onEvent: payload => void heard(entry, payload).catch(error => log(`Slack: ${bot} could not handle a message: ${messageOf(error)}`)),
			onState: state => {
				if (entry.closed) return;
				entry.gaveUp = !state.connected && !state.retrying;
				const lost = state.connected ? null : state.reason;
				if (lost !== entry.lost) log(lost === null ? `Slack: ${bot} is connected.` : `Slack: ${bot} cannot reach Slack: ${lost}`);
				const changed = lost !== entry.lost;
				entry.lost = lost;
				if (changed) onStateChanged?.(repository);
			},
		});
	}

	/** The bots of a list that should be heard here, by name. */
	function wantsOf(repository: string, list: Exclude<BotList, { state: "failed" }>): Map<string, Want> {
		const listed = list.state === "listed" ? list.bots : [];
		return new Map(listed.flatMap(bot => {
			const want = wanted(repository, bot);
			return want === null ? [] : [[bot.name, want] as const];
		}));
	}

	/** Whether a running socket still serves the bot as listed: same app and tokens, and not given up. */
	const stillWanted = (entry: Running, want: Want | undefined): want is Want =>
		want !== undefined && !entry.gaveUp && want.app === entry.app && want.botToken === entry.botToken && want.appToken === entry.appToken;

	/** Start a bot's socket, unless another bot already listens for its app: one socket per app. */
	function startUnlessShared(repository: string, bot: string, want: Want, lost: string | null): void {
		const holder = [...running.values()].find(entry => entry.app === want.app);
		const key = `${keyOf(repository, bot)}\0${want.app}`;
		if (holder === undefined) {
			sharing.delete(key);
			start(repository, bot, want, lost);
		} else if (!sharing.has(key)) {
			sharing.add(key);
			log(`Slack: ${bot} in ${repository} gets no socket: ${holder.bot} in ${holder.repository} already listens for its Slack app.`);
		}
	}

	function sync(repository: string, list: BotList): void {
		if (list.state !== "failed") tellIfLostChanged(repository, () => syncNow(repository, list));
	}

	function syncNow(repository: string, list: Exclude<BotList, { state: "failed" }>): void {
		const wants = wantsOf(repository, list);
		const gaveUp = new Map<string, string | null>();
		for (const entry of [...running.values()].filter(candidate => candidate.repository === repository)) {
			const want = wants.get(entry.bot);
			if (entry.gaveUp) gaveUp.set(entry.bot, entry.lost);
			if (!stillWanted(entry, want)) close(entry);
			else {
				// Callers, channels, and the like apply from the next message.
				entry.slack = want.slack;
				entry.owner = want.owner;
				entry.answering = want.answering;
			}
		}
		for (const [bot, want] of wants) if (!running.has(keyOf(repository, bot))) startUnlessShared(repository, bot, want, gaveUp.get(bot) ?? null);
	}

	async function threadOf(botToken: string, thread: { channel: string; threadTs: string }): Promise<SlackMessage[]> {
		const messages: SlackMessage[] = [];
		let cursor: string | undefined;
		for (let page = 0; page < THREAD_PAGES; page += 1) {
			const read = await api.replies(botToken, cursor === undefined ? { channel: thread.channel, ts: thread.threadTs } : { channel: thread.channel, ts: thread.threadTs, cursor });
			messages.push(...read.messages);
			if (read.next === null) break;
			cursor = read.next;
		}
		return messages;
	}

	/** Read the thread's bot messages: `reply` under the limit; at it, the stop message is posted once and `stopped`. */
	async function passLimit(entry: Running, thread: { channel: string; threadTs: string }): Promise<"reply" | "stopped"> {
		const self = await selfOf(entry);
		const limit = threadLimit(await threadOf(entry.botToken, thread), self.botId);
		if (limit === "stop") {
			await api.post(entry.botToken, { channel: thread.channel, threadTs: thread.threadTs, text: SLACK_THREAD_STOP });
			log(`Slack: ${entry.bot} stopped replying in a thread at its bot limit.`);
		}
		return limit === "reply" ? "reply" : "stopped";
	}

	/** Thread checks and replies run one at a time per bot, so two never both count 19 and post the 21st. */
	function inTurn<Result>(entry: Running, task: () => Promise<Result>): Promise<Result> {
		const result = entry.replies.then(task);
		entry.replies = result.catch(() => undefined);
		return result;
	}

	async function replyNow(entry: Running, thread: { channel: string; threadTs: string }, text: string): Promise<SlackReplyResult> {
		const { repository, bot } = entry;
		try {
			if (await passLimit(entry, thread) === "stopped") return { outcome: "stopped" };
			const posted = await api.post(entry.botToken, { channel: thread.channel, threadTs: thread.threadTs, text });
			onActivity?.({ repository, bot, kind: "replied" });
			return { outcome: "posted", ts: posted.ts };
		} catch (error) {
			const message = messageOf(error);
			onActivity?.({ repository, bot, kind: "reply-failed", reason: message });
			return { outcome: "failed", message };
		}
	}

	return {
		sync,
		drop(repository, bot) {
			const entry = running.get(keyOf(repository, bot));
			if (entry !== undefined) tellIfLostChanged(repository, () => close(entry));
		},
		forget(repository) {
			tellIfLostChanged(repository, () => {
				for (const entry of [...running.values()]) if (entry.repository === repository) close(entry);
			});
		},
		stopAll() {
			for (const entry of [...running.values()]) close(entry);
		},
		lost: (repository, bot) => running.get(keyOf(repository, bot))?.lost ?? null,
		async thread(call) {
			const entry = running.get(keyOf(call.repository, call.bot));
			if (entry === undefined || entry.closed || entry.slack.mode !== "answer") return null;
			if (call.threadTs === call.ts) return [];
			const self = await selfOf(entry);
			// Slack's times are strings that sort as numbers; only what was written before the call is the thread so far.
			const before = (await threadOf(entry.botToken, { channel: call.channel, threadTs: call.threadTs })).filter(message => Number(message.ts) < Number(call.ts));
			return Promise.all(before.map(async message => ({
				who: message.botId === self.botId ? entry.bot : await nameOf(entry, message.user ?? message.botId ?? "someone"),
				text: message.text,
			})));
		},
		reply(repository, bot, thread, text) {
			const entry = running.get(keyOf(repository, bot));
			if (entry === undefined) return Promise.resolve({ outcome: "failed", message: `${bot} is not connected to Slack on this machine.` });
			return inTurn(entry, () => replyNow(entry, thread, text));
		},
	};
}
