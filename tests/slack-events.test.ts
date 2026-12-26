import { describe, expect, test } from "bun:test";
import type { BotSlack } from "../src/shared/slack";
import {
	SLACK_REFUSE_EVERY_MS, SLACK_THREAD_STOP, type SlackBotSelf, type SlackEvent, decideSlackEvent, readSlackEvent, slackOwnerOnly, slackRefusal, threadLimit, withoutMention,
} from "../src/shared/slack-events";

const OWNER = "U0OWNER001";
const LISTED = "U0LISTED01";
const STRANGER = "U0STRANGE1";
const LISTED_BOT = "B0SCANBOT1";
const OTHER_BOT = "B0OTHERBT1";
const SELF_USER = "U0TICKETB1";
const SELF_BOT = "B0TICKETB1";
const CHANNEL = "C0SECURITY";

const SLACK: BotSlack = { mode: "issue", app: "A0456KLMNP", owner: OWNER, channels: null, direct: true, callers: [LISTED, LISTED_BOT] };

function self(slack: Partial<BotSlack> = {}): SlackBotSelf {
	return { name: "ticket-bot", slack: { ...SLACK, ...slack }, owner: OWNER, ownerName: "Sam", user: SELF_USER, botId: SELF_BOT };
}

function mention(fields: Partial<SlackEvent> = {}): SlackEvent {
	return { kind: "mention", user: LISTED, botId: null, channel: CHANNEL, ts: "1700000000.000100", threadTs: null, text: `<@${SELF_USER}> the login page is broken`, ...fields };
}

const none = { refusedAt: new Map<string, number>() };
const NOW = 1_700_000_000_000;

describe("readSlackEvent", () => {
	test("reads a mention and a direct message", () => {
		expect(readSlackEvent({ event: { type: "app_mention", user: LISTED, channel: CHANNEL, ts: "1.2", thread_ts: "1.1", text: "hi" } }))
			.toEqual({ kind: "mention", user: LISTED, botId: null, channel: CHANNEL, ts: "1.2", threadTs: "1.1", text: "hi" });
		expect(readSlackEvent({ event: { type: "message", channel_type: "im", user: LISTED, channel: "D0DIRECT01", ts: "1.3", text: "hello" } }))
			.toEqual({ kind: "direct", user: LISTED, botId: null, channel: "D0DIRECT01", ts: "1.3", threadTs: null, text: "hello" });
	});

	test("reads another app's mention by its bot ID", () => {
		expect(readSlackEvent({ event: { type: "app_mention", subtype: "bot_message", bot_id: LISTED_BOT, channel: CHANNEL, ts: "1.4", text: "x" } })?.botId).toBe(LISTED_BOT);
	});

	test("reads nothing from edits, deletions, channel messages, or malformed events", () => {
		expect(readSlackEvent({ event: { type: "message", channel_type: "im", subtype: "message_changed", channel: "D0DIRECT01", ts: "1.5" } })).toBeNull();
		expect(readSlackEvent({ event: { type: "message", channel_type: "channel", user: LISTED, channel: CHANNEL, ts: "1.6", text: "x" } })).toBeNull();
		expect(readSlackEvent({ event: { type: "app_mention", channel: CHANNEL, ts: "1.7", text: "x" } })).toBeNull();
		expect(readSlackEvent({ event: { type: "app_mention", user: LISTED, ts: "1.7" } })).toBeNull();
		expect(readSlackEvent(null)).toBeNull();
		expect(readSlackEvent({ event: "text" })).toBeNull();
	});
});

describe("decideSlackEvent", () => {
	test("calls a listed person, with the bot's own mention taken out and the message as the thread", () => {
		expect(decideSlackEvent(mention(), self(), none, NOW)).toEqual({ kind: "call", caller: LISTED, channel: CHANNEL, ts: "1700000000.000100", threadTs: "1700000000.000100", text: "the login page is broken", teammate: true });
	});

	test("answers in the thread a mention was written in", () => {
		const decision = decideSlackEvent(mention({ threadTs: "1699999999.000001" }), self(), none, NOW);
		expect(decision.kind === "call" && decision.threadTs).toBe("1699999999.000001");
	});

	test("calls the owner though the owner is not listed", () => {
		expect(decideSlackEvent(mention({ user: OWNER }), self({ callers: [LISTED] }), none, NOW)).toMatchObject({ kind: "call", caller: OWNER });
	});

	test("only the owner's own message is not a teammate's: not another person's, a listed app's, or an app's writing as the owner", () => {
		const teammate = (event: Partial<SlackEvent>) => {
			const decision = decideSlackEvent(mention(event), self(), none, NOW);
			return decision.kind === "call" ? decision.teammate : decision.kind;
		};
		expect(teammate({ user: OWNER })).toBe(false);
		expect(teammate({ user: LISTED })).toBe(true);
		expect(teammate({ user: "U0SCANUSR1", botId: LISTED_BOT })).toBe(true);
		expect(teammate({ user: OWNER, botId: LISTED_BOT })).toBe(true);
	});

	test("an answer bot answers its owner alone: it tells every other person so, and ignores apps", () => {
		const answer = (event: Partial<SlackEvent>) => decideSlackEvent(mention(event), self({ mode: "answer" }), none, NOW);
		expect(answer({ user: OWNER })).toMatchObject({ kind: "call", caller: OWNER, teammate: false });
		const told = slackOwnerOnly("Sam", "ticket-bot");
		expect(told).toBe("@ticket-bot answers only Sam, on their own sign-in. Connect your own bot to ask.");
		expect(answer({ user: LISTED })).toMatchObject({ kind: "refuse", caller: LISTED, text: told });
		expect(answer({ user: STRANGER })).toMatchObject({ kind: "refuse", caller: STRANGER, text: told });
		expect(answer({ user: "U0SCANUSR1", botId: LISTED_BOT })).toEqual({ kind: "ignore", why: "unlisted-bot" });
		expect(answer({ user: OWNER, botId: LISTED_BOT })).toEqual({ kind: "ignore", why: "unlisted-bot" });
		expect(answer({ user: null, botId: OTHER_BOT })).toEqual({ kind: "ignore", why: "unlisted-bot" });
		expect(decideSlackEvent(mention({ user: LISTED }), self({ mode: "answer" }), { refusedAt: new Map([[LISTED, NOW]]) }, NOW)).toEqual({ kind: "ignore", why: "refused-recently" });
	});

	test("calls a listed bot, by its bot ID", () => {
		expect(decideSlackEvent(mention({ user: "U0SCANUSR1", botId: LISTED_BOT }), self(), none, NOW)).toMatchObject({ kind: "call", caller: LISTED_BOT });
	});

	test("ignores an unlisted bot silently", () => {
		expect(decideSlackEvent(mention({ user: "U0OTHERUS1", botId: OTHER_BOT }), self(), none, NOW)).toEqual({ kind: "ignore", why: "unlisted-bot" });
		expect(decideSlackEvent(mention({ user: null, botId: OTHER_BOT }), self(), none, NOW)).toEqual({ kind: "ignore", why: "unlisted-bot" });
	});

	test("ignores the bot's own messages, by member ID and by bot ID", () => {
		expect(decideSlackEvent(mention({ user: SELF_USER }), self(), none, NOW)).toEqual({ kind: "ignore", why: "own" });
		expect(decideSlackEvent(mention({ user: null, botId: SELF_BOT }), self(), none, NOW)).toEqual({ kind: "ignore", why: "own" });
	});

	test("ignores a mention in a channel `channels` does not list, and calls in one it does", () => {
		expect(decideSlackEvent(mention({ channel: "C0RANDOM01" }), self({ channels: [CHANNEL] }), none, NOW)).toEqual({ kind: "ignore", why: "channel" });
		expect(decideSlackEvent(mention(), self({ channels: [CHANNEL] }), none, NOW).kind).toBe("call");
	});

	test("ignores direct messages when `direct` is off; `channels` never filters them", () => {
		const direct = mention({ kind: "direct", channel: "D0DIRECT01", text: "help" });
		expect(decideSlackEvent(direct, self({ direct: false }), none, NOW)).toEqual({ kind: "ignore", why: "direct-off" });
		expect(decideSlackEvent(direct, self({ channels: [CHANNEL] }), none, NOW)).toMatchObject({ kind: "call", text: "help" });
	});

	test("refuses an unlisted person, naming the owner and the bot, in the thread only when there is one", () => {
		expect(decideSlackEvent(mention({ user: STRANGER }), self(), none, NOW)).toEqual({
			kind: "refuse", caller: STRANGER, channel: CHANNEL, threadTs: null,
			text: "Only people Sam has added can ask @ticket-bot. Ask Sam.",
		});
		expect(decideSlackEvent(mention({ user: STRANGER, threadTs: "1699999999.000001" }), self(), none, NOW)).toMatchObject({ kind: "refuse", threadTs: "1699999999.000001" });
	});

	test("refuses each person once per hour", () => {
		const refused = { refusedAt: new Map([[STRANGER, NOW]]) };
		expect(decideSlackEvent(mention({ user: STRANGER }), self(), refused, NOW + 1)).toEqual({ kind: "ignore", why: "refused-recently" });
		expect(decideSlackEvent(mention({ user: STRANGER }), self(), refused, NOW + SLACK_REFUSE_EVERY_MS - 1).kind).toBe("ignore");
		expect(decideSlackEvent(mention({ user: STRANGER }), self(), refused, NOW + SLACK_REFUSE_EVERY_MS).kind).toBe("refuse");
		expect(decideSlackEvent(mention({ user: "U0SOMEONE1" }), self(), refused, NOW + 1).kind).toBe("refuse");
	});
});

describe("withoutMention and slackRefusal", () => {
	test("takes out every form of the bot's own mention and keeps others", () => {
		expect(withoutMention(`<@${SELF_USER}|ticket-bot> ask <@U0OTHERUS1> and <@${SELF_USER}> again`, SELF_USER)).toBe("ask <@U0OTHERUS1> and again");
	});

	test("says who to ask", () => {
		expect(slackRefusal("Sam", "ticket-bot")).toBe("Only people Sam has added can ask @ticket-bot. Ask Sam.");
	});
});

describe("threadLimit", () => {
	const fromBots = (count: number, botId = OTHER_BOT) => Array.from({ length: count }, () => ({ botId, text: "done" }));
	const people = Array.from({ length: 30 }, () => ({ botId: null, text: "please" }));

	test("19 bot messages, all bots together, may get a reply; people's messages do not count", () => {
		expect(threadLimit([...people, ...fromBots(10), ...fromBots(9, SELF_BOT)], SELF_BOT)).toBe("reply");
	});

	test("20 bot messages get the stop message, once", () => {
		expect(threadLimit(fromBots(20), SELF_BOT)).toBe("stop");
		expect(threadLimit([...fromBots(20), { botId: SELF_BOT, text: SLACK_THREAD_STOP }], SELF_BOT)).toBe("stopped");
		expect(SLACK_THREAD_STOP).toBe("I stopped here: this thread has reached 20 bot replies.");
	});

	test("another bot's stop message does not stop this one from posting its own", () => {
		expect(threadLimit([...fromBots(20), { botId: OTHER_BOT, text: SLACK_THREAD_STOP }], SELF_BOT)).toBe("stop");
	});
});
