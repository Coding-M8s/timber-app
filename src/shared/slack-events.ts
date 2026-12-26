import type { BotSlack } from "./slack";

/**
 * Who may call a Slack bot, and when a thread has had enough (issue 671): the
 * pure part. The main process hears Slack's events over Socket Mode
 * (src/bun/slack-socket.ts) and acts on what is decided here
 * (src/bun/slack-bots.ts). Nothing here logs, and no message text is kept.
 */

/** One message that may call a bot: a mention in a channel, or a direct message. */
export interface SlackEvent {
	kind: "mention" | "direct";
	/** The member who wrote it; another app's message may carry its bot user too. */
	user: string | null;
	/** The bot that wrote it, for another app's message. */
	botId: string | null;
	channel: string;
	ts: string;
	/** The thread it was written in, or null at the top of a channel. */
	threadTs: string | null;
	text: string;
}

/**
 * A call to a bot, handed on once it is decided: to the window for `issue`
 * mode, whose text becomes the issue's body (issue 673), and kept in the main
 * process for `answer` mode (issue 674). `caller` is a member ID, or a bot ID
 * for another app; `threadTs` is the thread to answer in.
 */
export interface SlackCall {
	repository: string;
	bot: string;
	mode: BotSlack["mode"];
	caller: string;
	channel: string;
	ts: string;
	threadTs: string;
	text: string;
	/** The message's link (`chat.getPermalink`), for an issue's body; null when Slack did not give one, and for answer mode. */
	permalink: string | null;
	/** Someone other than the bot's owner called: no agent starts by itself for it (issue 1254). */
	teammate: boolean;
}

/** A bot as a decision needs it: its name, its file's `slack` block, its owner, and who it is in Slack. */
export interface SlackBotSelf {
	name: string;
	slack: BotSlack;
	/** The owner's member ID, from the file or from Connect Slack. */
	owner: string | null;
	/** The owner as a refusal names them. */
	ownerName: string;
	/** The bot's own member ID and bot ID (`auth.test`). */
	user: string;
	botId: string;
}

/** What a bot remembers between events: when it last refused each caller. */
export interface SlackMemory {
	refusedAt: ReadonlyMap<string, number>;
}

/** A caller is refused at most once in this long, per bot. */
export const SLACK_REFUSE_EVERY_MS = 60 * 60_000;

export type SlackDecision =
	| { kind: "ignore"; why: "own" | "direct-off" | "channel" | "unlisted-bot" | "refused-recently" }
	| { kind: "call"; caller: string; channel: string; ts: string; threadTs: string; text: string; teammate: boolean }
	/** `threadTs` null for a message at the top of a channel or direct message, which has no thread yet. */
	| { kind: "refuse"; caller: string; channel: string; threadTs: string | null; text: string };

/** Message kinds that are written by someone: edits, deletions, joins, and the like are not calls. */
const CALLING_SUBTYPES = new Set([undefined, "bot_message", "file_share", "thread_broadcast"]);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const filled = (value: unknown): string | null => typeof value === "string" && value.length > 0 ? value : null;

/** The message an `events_api` envelope's payload carries, or null for anything that is not a call. */
export function readSlackEvent(payload: unknown): SlackEvent | null {
	const event = isRecord(payload) ? payload.event : null;
	if (!isRecord(event)) return null;
	const kind = event.type === "app_mention" ? "mention" : event.type === "message" && event.channel_type === "im" ? "direct" : null;
	if (kind === null || !CALLING_SUBTYPES.has(event.subtype as string | undefined)) return null;
	const channel = filled(event.channel);
	const ts = filled(event.ts);
	const user = filled(event.user);
	const botId = filled(event.bot_id);
	if (channel === null || ts === null || (user === null && botId === null)) return null;
	return { kind, user, botId, channel, ts, threadTs: filled(event.thread_ts), text: typeof event.text === "string" ? event.text : "" };
}

/** The text with the bot's own mentions taken out (`<@U…>` and `<@U…|name>`). */
export function withoutMention(text: string, user: string): string {
	return text.split(new RegExp(`<@${user}(?:\\|[^>]*)?>`, "u")).join("").replace(/[ \t]{2,}/gu, " ").trim();
}

/** What an unlisted person is told, once an hour, seen by them only. */
export const slackRefusal = (ownerName: string, bot: string) => `Only people ${ownerName} has added can ask @${bot}. Ask ${ownerName}.`;

/** What anyone but the owner is told by an answer bot, once an hour, seen by them only: it runs on the owner's own sign-in. */
export const slackOwnerOnly = (ownerName: string, bot: string) => `@${bot} answers only ${ownerName}, on their own sign-in. Connect your own bot to ask.`;

type Ignored = Extract<SlackDecision, { kind: "ignore" }>["why"];

/** Why a message is not for the bot at all, whoever wrote it, or null. */
function notHeard(event: SlackEvent, bot: SlackBotSelf): Ignored | null {
	if (event.user === bot.user || event.botId === bot.botId) return "own";
	if (event.kind === "direct") return bot.slack.direct ? null : "direct-off";
	return bot.slack.channels !== null && !bot.slack.channels.includes(event.channel) ? "channel" : null;
}

/** Whether the owner wrote it themselves: not through an app. */
const fromOwner = (event: SlackEvent, bot: SlackBotSelf) => event.botId === null && event.user !== null && event.user === bot.owner;

/** The member or app the message calls the bot for, or null for one it does not answer. */
function callerOf(event: SlackEvent, bot: SlackBotSelf): string | null {
	if (bot.slack.mode === "answer") return fromOwner(event, bot) ? event.user : null;
	const listed = (id: string | null) => id !== null && (id === bot.owner || bot.slack.callers.includes(id));
	if (listed(event.botId)) return event.botId;
	return listed(event.user) ? event.user : null;
}

/** What a person the bot does not answer is told, once an hour; an app is ignored silently. */
function refusalOf(event: SlackEvent, bot: SlackBotSelf, memory: SlackMemory, now: number): SlackDecision {
	if (event.botId !== null || event.user === null) return { kind: "ignore", why: "unlisted-bot" };
	const refused = memory.refusedAt.get(event.user);
	if (refused !== undefined && now - refused < SLACK_REFUSE_EVERY_MS) return { kind: "ignore", why: "refused-recently" };
	const told = bot.slack.mode === "answer" ? slackOwnerOnly : slackRefusal;
	return { kind: "refuse", caller: event.user, channel: event.channel, threadTs: event.threadTs, text: told(bot.ownerName, bot.name) };
}

/**
 * Whether an event calls a bot, pure. Ignored: the bot's own messages, a
 * mention in a channel `channels` does not list, a direct message when
 * `direct` is off, an unlisted bot (silently), and an unlisted person refused
 * within the hour. Called: the owner, though unlisted, and every listed
 * caller, person or bot. Refused: any other person. `channels` applies to
 * mentions only, since Timber lists channel IDs there, never a direct
 * message's. An `answer` bot calls for its owner alone, listed or not
 * (issue 1254): every other person is refused, and every app ignored, also
 * one writing as the owner.
 */
export function decideSlackEvent(event: SlackEvent, bot: SlackBotSelf, memory: SlackMemory, now: number): SlackDecision {
	const why = notHeard(event, bot);
	if (why !== null) return { kind: "ignore", why };
	const caller = callerOf(event, bot);
	if (caller === null) return refusalOf(event, bot, memory, now);
	const { channel, ts } = event;
	return { kind: "call", caller, channel, ts, threadTs: event.threadTs ?? ts, text: withoutMention(event.text, bot.user), teammate: !fromOwner(event, bot) };
}

/** Bot messages in one thread, all bots together, after which no bot of this app replies there. */
export const SLACK_THREAD_BOT_LIMIT = 20;
export const SLACK_THREAD_STOP = `I stopped here: this thread has reached ${SLACK_THREAD_BOT_LIMIT} bot replies.`;

/**
 * Before any reply: `reply` under the limit; at it, `stop` to post the stop
 * message once, or `stopped` when this bot posted it already. Read from the
 * thread itself, so a restart never posts it twice.
 */
export function threadLimit(messages: readonly { botId: string | null; text: string }[], ownBotId: string): "reply" | "stop" | "stopped" {
	const fromBots = messages.filter(message => message.botId !== null);
	if (fromBots.length < SLACK_THREAD_BOT_LIMIT) return "reply";
	return fromBots.some(message => message.botId === ownBotId && message.text === SLACK_THREAD_STOP) ? "stopped" : "stop";
}
