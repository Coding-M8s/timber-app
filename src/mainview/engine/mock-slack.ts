import type { Engine } from "../../shared/engine";
import {
	SLACK_APP_TOKEN_WRONG, SLACK_BOT_TOKEN_WRONG, SLACK_CONFIG_WRONG, type SlackBotHeld, cleanSlackToken, isSlackAppToken, isSlackBotToken, slackAppSettingsUrl, slackStateOf,
} from "../../shared/slack";
import type { SlackCall } from "../../shared/slack-events";

/** The part of the engine about connecting bots to Slack. */
export type SlackCapabilities = Pick<Engine, "slackConnectStart" | "slackConnectFinish" | "slackDisconnect" | "slackState" | "onSlackCall">;

/** A step of Connect Slack the mock can make fail. */
export type SlackStep = "start" | "finish";

/** One call the mock was asked, oldest first, for tests: the method, the repository, and the bot. Tokens are never kept. */
export interface SlackAsked {
	method: Exclude<keyof SlackCapabilities, "onSlackCall">;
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
	/** Act out a Slack message calling an issue-mode bot: every `onSlackCall` listener hears it. */
	callSlackBot(call: SlackCall): void;
}

/** The owner's display name the pretend Slack gives. */
const OWNER_NAME = "Sam Example";

export interface MockSlackOptions {
	/** Apps this machine holds at the start, connected, by repository and bot, as the sample's are. */
	held?: readonly { repository: string; bot: string; app: string; owner: string }[];
	/** Write the app and owner into the bot's `slack` block once connected, as the main process's finish does. */
	writeIds?: (repository: string, bot: string, app: string, owner: string) => void;
}

/** Connect Slack as the main process would, with a pretend Slack and no token kept. */
export function createMockSlack(options: MockSlackOptions = {}): SlackCapabilities & SlackControls {
	let configSaved = false;
	const failures = new Map<SlackStep, string>();
	const calls: SlackAsked[] = [];
	const lost = new Map<string, string>();
	const listeners = new Set<(call: SlackCall) => void>();
	const held = new Map<string, SlackBotHeld>();
	let made = 0;
	const keyOf = (repository: string, bot: string) => `${repository}\0${bot}`;
	for (const { repository, bot, app, owner } of options.held ?? []) held.set(keyOf(repository, bot), { app, owner, connected: true });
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
			if (entry === undefined) held.set(keyOf(repository, bot), { app, owner: null, connected: false });
			return { outcome: "created", app, settingsUrl: slackAppSettingsUrl(app) };
		},
		async slackConnectFinish(repository, bot, botToken, appToken) {
			note("slackConnectFinish", repository, bot);
			const cleanBot = cleanSlackToken(botToken);
			const cleanApp = cleanSlackToken(appToken);
			if (cleanBot === null || !isSlackBotToken(cleanBot)) return { outcome: "failed", message: SLACK_BOT_TOKEN_WRONG };
			if (cleanApp === null || !isSlackAppToken(cleanApp)) return { outcome: "failed", message: SLACK_APP_TOKEN_WRONG };
			const entry = held.get(keyOf(repository, bot));
			if (entry === undefined) return { outcome: "failed", message: `No Slack app was made for ${bot} on this machine. Connect Slack first.` };
			const failure = failures.get("finish");
			if (failure !== undefined) return { outcome: "failed", message: failure };
			const connected = { ...entry, owner: "U0MOCK0001", connected: true };
			held.set(keyOf(repository, bot), connected);
			options.writeIds?.(repository, bot, connected.app, connected.owner);
			return { outcome: "connected", state: slackStateOf(connected, connected.app, { ownerName: OWNER_NAME }) };
		},
		async slackDisconnect(repository, bot) {
			note("slackDisconnect", repository, bot);
			const entry = held.get(keyOf(repository, bot));
			if (entry !== undefined) held.set(keyOf(repository, bot), { ...entry, connected: false });
			return { outcome: "disconnected" };
		},
		async slackState(repository, bot, app) {
			note("slackState", repository, bot);
			return slackStateOf(held.get(keyOf(repository, bot)) ?? null, app, { ownerName: OWNER_NAME, lost: lost.get(keyOf(repository, bot)) ?? null });
		},
		onSlackCall(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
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
			if (reason === null) lost.delete(keyOf(repository, bot));
			else lost.set(keyOf(repository, bot), reason);
		},
		callSlackBot: call => {
			for (const listener of [...listeners]) listener({ ...call });
		},
	};
}
