import type { Engine } from "../../shared/engine";
import type { EmitEngineEvent } from "../../shared/engine-events";
import {
	SLACK_APP_TOKEN_WRONG, SLACK_BOT_TOKEN_WRONG, SLACK_CONFIG_WRONG, type SlackActivity, type SlackBotHeld, type SlackMembersResult, type SlackPerson, cleanSlackToken, isSlackAppToken, isSlackBotToken,
	isSlackMemberId, slackAppSettingsUrl, slackStateOf,
} from "../../shared/slack";
import type { SlackCall } from "../../shared/slack-events";
import { type SlackItem, type SlackItemsByRepository, readSlackItem, withSlackItem, withoutSlackItem } from "../../shared/slack-items";

/** The part of the engine about Slack: connecting bots, issue mode's calls, replies, and items, the Callers picker, and what bots did. */
export type SlackCapabilities = Pick<Engine, "slackConnectStart" | "slackConnectFinish" | "slackDisconnect" | "slackState" | "slackMembers" | "slackAddCallers" | "slackReply" | "slackItems" | "putSlackItem" | "removeSlackItem">;

/** A step of Connect Slack the mock can make fail. */
export type SlackStep = "start" | "finish";

/** One call the mock was asked, oldest first, for tests: the method, the repository, and the bot. Tokens are never kept. */
export interface SlackAsked {
	method: "slackConnectStart" | "slackConnectFinish" | "slackDisconnect" | "slackState" | "slackMembers" | "slackAddCallers";
	repository: string;
	bot: string;
}

export interface SlackControls {
	/** Decide whether a configuration token is saved for a workspace. False at the start. */
	setSlackConfigSaved(saved: boolean): void;
	/** Make a step of Connect Slack fail with Slack's reason from now on, or null to let it work. */
	failSlackStep(step: SlackStep, message: string | null): void;
	/** Every Slack call asked, oldest first. */
	slackCalls(): SlackAsked[];
	/** Make a connected bot's socket lose Slack with a reason, or null to have it connected again. */
	setSlackLost(repository: string, bot: string, reason: string | null): void;
	/** Act out a Slack message calling an issue-mode bot: every `onSlackCall` listener hears it, and its thread may be replied in. */
	callSlackBot(call: SlackCall): void;
	/** Every line posted in a thread, oldest first. */
	slackReplies(): { repository: string; bot: string; channel: string; threadTs: string; text: string }[];
	/** Make replies fail with a reason from now on, or null to let them post. */
	failSlackReplies(message: string | null): void;
	/** Decide the people of the pretend workspace, or a failure with Slack's reason. */
	setSlackMembers(result: SlackMembersResult): void;
	/** Whether the bot token of the bot's app is held, which is what a watch bot needs. */
	slackHoldsBotToken(repository: string, bot: string, app: string): boolean;
	/** Act out what a Slack bot did: every `onSlackActivity` listener hears it. */
	emitSlackActivity(activity: SlackActivity): void;
}

/** The people of the pretend workspace at the start: the owner, the two sample callers, and two more. */
export const SAMPLE_SLACK_PEOPLE: readonly SlackPerson[] = [
	{ id: "U0MOCK0001", name: "Sam Example", realName: null },
	{ id: "U0MOCK0002", name: "Ada", realName: "Ada Lovelace" },
	{ id: "U0MOCK0003", name: "Grace", realName: "Grace Hopper" },
	{ id: "U0MOCK0004", name: "Linus", realName: null },
	{ id: "U0MOCK0005", name: "Margaret", realName: "Margaret Hamilton" },
];

/** The owner's display name the pretend Slack gives. */
const OWNER_NAME = "Sam Example";

export interface MockSlackOptions {
	/** Tells the engine's Slack events (calls, activity, and a bot's state). Told to nobody when left out. */
	emit?: EmitEngineEvent;
	/** Apps this machine holds at the start, connected, by repository and bot, as the sample's are. A watch bot's holds no app-level token. */
	held?: readonly { repository: string; bot: string; app: string; owner: string; watch?: boolean }[];
	/** Write the app and owner into the bot's `slack` block once connected, as the main process's finish does. */
	writeIds?: (repository: string, bot: string, app: string, owner: string) => void;
	/** Whether the bot's file, as listed now, is a watch bot, which needs no app-level token. */
	isWatch?: (repository: string, bot: string) => boolean;
	/** Add member IDs to the callers of the bot's `slack` block, as the main process does. */
	writeCallers?: (repository: string, bot: string, members: readonly string[]) => void;
}

/** Connect Slack as the main process would, with a pretend Slack and no token kept. */
export function createMockSlack(options: MockSlackOptions = {}): SlackCapabilities & SlackControls {
	let configSaved = false;
	const failures = new Map<SlackStep, string>();
	const calls: SlackAsked[] = [];
	const lost = new Map<string, string>();
	const emit: EmitEngineEvent = options.emit ?? (() => {});
	let members: SlackMembersResult = { outcome: "listed", people: [...SAMPLE_SLACK_PEOPLE], cut: false };
	/** Only a bot whose tokens are held here reads its workspace or writes its callers. */
	const notConnected = (repository: string, bot: string) => held.get(keyOf(repository, bot))?.connected === true ? null : `${bot} is not connected to Slack on this machine. Only its owner's machine can do this.`;
	const held = new Map<string, SlackBotHeld>();
	let made = 0;
	let items: SlackItemsByRepository = {};
	const relayed = new Set<string>();
	const replies: { repository: string; bot: string; channel: string; threadTs: string; text: string }[] = [];
	let replyFailure: string | null = null;
	const threadKey = (repository: string, bot: string, channel: string, threadTs: string) => [repository, bot, channel, threadTs].join("\0");
	const knows = (repository: string, bot: string, channel: string, threadTs: string) => relayed.has(threadKey(repository, bot, channel, threadTs))
		|| (items[repository] ?? []).some(item => item.bot === bot && item.channel === channel && item.threadTs === threadTs);
	const keyOf = (repository: string, bot: string) => `${repository}\0${bot}`;
	for (const { repository, bot, app, owner, watch } of options.held ?? []) held.set(keyOf(repository, bot), { app, owner, connected: watch !== true, posts: true });
	const note = (method: SlackAsked["method"], repository: string, bot: string) => calls.push({ method, repository, bot });

	return {
		async slackConnectStart(repository, bot, config) {
			note("slackConnectStart", repository, bot);
			if (config !== undefined) {
				if (cleanSlackToken(config.configToken) === null || cleanSlackToken(config.refreshToken) === null) return { outcome: "failed", message: SLACK_CONFIG_WRONG };
				configSaved = true;
			}
			const failure = failures.get("start");
			if (failure !== undefined) return { outcome: "failed", message: failure };
			const entry = held.get(keyOf(repository, bot));
			if (entry === undefined && !configSaved) return { outcome: "needs-config" };
			const app = entry?.app ?? `A0MOCK${String(++made).padStart(4, "0")}`;
			if (entry === undefined) held.set(keyOf(repository, bot), { app, owner: null, connected: false, posts: false });
			return { outcome: "created", app, settingsUrl: slackAppSettingsUrl(app) };
		},
		async slackConnectFinish(repository, bot, botToken, appToken) {
			note("slackConnectFinish", repository, bot);
			const cleanBot = cleanSlackToken(botToken);
			const cleanApp = cleanSlackToken(appToken);
			if (cleanBot === null || !isSlackBotToken(cleanBot)) return { outcome: "failed", message: SLACK_BOT_TOKEN_WRONG };
			const watch = options.isWatch?.(repository, bot) === true;
			if (!watch && (cleanApp === null || !isSlackAppToken(cleanApp))) return { outcome: "failed", message: SLACK_APP_TOKEN_WRONG };
			const entry = held.get(keyOf(repository, bot));
			if (entry === undefined) return { outcome: "failed", message: `No Slack app was made for ${bot} on this machine. Connect Slack first.` };
			const failure = failures.get("finish");
			if (failure !== undefined) return { outcome: "failed", message: failure };
			const connected = { ...entry, owner: "U0MOCK0001", connected: !watch, posts: true };
			held.set(keyOf(repository, bot), connected);
			options.writeIds?.(repository, bot, connected.app, connected.owner);
			return { outcome: "connected", state: slackStateOf(connected, connected.app, { ownerName: OWNER_NAME, watch }) };
		},
		async slackDisconnect(repository, bot) {
			note("slackDisconnect", repository, bot);
			const entry = held.get(keyOf(repository, bot));
			if (entry !== undefined) held.set(keyOf(repository, bot), { ...entry, connected: false, posts: false });
			return { outcome: "disconnected" };
		},
		async slackState(repository, bot, app, _owner, watch) {
			note("slackState", repository, bot);
			return slackStateOf(held.get(keyOf(repository, bot)) ?? null, app, { ownerName: OWNER_NAME, lost: lost.get(keyOf(repository, bot)) ?? null, watch: watch === true });
		},
		async slackReply(repository, bot, thread, text) {
			if (text.trim() === "" || !knows(repository, bot, thread.channel, thread.threadTs)) return { outcome: "failed", message: `${bot} was not called in that Slack thread, so nothing was posted.` };
			if (replyFailure !== null) return { outcome: "failed", message: replyFailure };
			replies.push({ repository, bot, channel: thread.channel, threadTs: thread.threadTs, text });
			return { outcome: "posted", ts: `${replies.length}.0` };
		},
		async slackItems(repository) {
			return structuredClone(items[repository] ?? []);
		},
		async putSlackItem(repository, value) {
			const item: SlackItem | null = readSlackItem(value);
			if (item === null) return { ok: false, message: "The Slack item is not complete. Nothing was saved." };
			if (!knows(repository, item.bot, item.channel, item.threadTs)) return { ok: false, message: `${item.bot} was not called in that Slack thread. Nothing was saved.` };
			items = withSlackItem(items, repository, item);
			return { ok: true };
		},
		async removeSlackItem(repository, bot, key) {
			items = withoutSlackItem(items, repository, bot, key);
			return { ok: true };
		},
		async slackMembers(repository, bot) {
			note("slackMembers", repository, bot);
			const problem = notConnected(repository, bot);
			if (problem !== null) return { outcome: "failed", message: problem };
			return members.outcome === "listed" ? { ...members, people: members.people.map(person => ({ ...person })) } : { ...members };
		},
		async slackAddCallers(repository, bot, ids) {
			note("slackAddCallers", repository, bot);
			const problem = notConnected(repository, bot);
			if (problem !== null) return { outcome: "failed", message: problem };
			if (ids.length === 0 || !ids.every(isSlackMemberId)) return { outcome: "failed", message: "Choose people from the workspace to add." };
			options.writeCallers?.(repository, bot, ids);
			return { outcome: "added" };
		},
		slackHoldsBotToken: (repository, bot, app) => {
			const entry = held.get(keyOf(repository, bot));
			return entry?.posts === true && entry.app === app;
		},
		setSlackConfigSaved: saved => {
			configSaved = saved;
		},
		failSlackStep: (step, message) => {
			if (message === null) failures.delete(step);
			else failures.set(step, message);
		},
		slackCalls: () => calls.map(call => ({ ...call })),
		setSlackLost: (repository, bot, reason) => {
			const before = lost.get(keyOf(repository, bot)) ?? null;
			if (reason === null) lost.delete(keyOf(repository, bot));
			else lost.set(keyOf(repository, bot), reason);
			if (reason !== before) emit("slackStateChanged", repository);
		},
		callSlackBot: call => {
			relayed.add(threadKey(call.repository, call.bot, call.channel, call.threadTs));
			emit("slackCall", { ...call });
		},
		slackReplies: () => replies.map(reply => ({ ...reply })),
		failSlackReplies: message => {
			replyFailure = message;
		},
		setSlackMembers: result => {
			members = result;
		},
		emitSlackActivity: activity => {
			emit("slackActivity", { ...activity });
		},
	};
}
